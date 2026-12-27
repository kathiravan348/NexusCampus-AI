"""Tenant-scoped inventory reads and straight-line depreciation (D180)."""

from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import func, select

from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Institution
from nexus.modules.m47.service import not_found
from nexus.modules.m57.models import Asset, InventoryStore, StockItem, StockLevel
from nexus.modules.m57.schemas import AssetDepreciationOut, StockLevelOut

READ = "m57.inventory.read"
MANAGE = "m57.inventory.manage"


async def require_filter(
    auth: Authorized, model: type[InventoryStore] | type[StockItem] | type[Asset], value: str | None
) -> str | None:
    row_id = (value or "").strip()
    if row_id and await auth.ctx.db.scalar(select(model.id).where(model.id == row_id)) is None:
        raise not_found()
    return row_id or None


async def asset_row(auth: Authorized, asset_id: str) -> Asset:
    row = await auth.ctx.db.scalar(select(Asset).where(Asset.id == asset_id))
    if row is None:
        raise not_found()
    return row


async def levels(auth: Authorized, page: PageQuery, store_id: str | None) -> Page[StockLevelOut]:
    db = auth.ctx.db
    statement = select(
        StockLevel.tenant_id,
        StockLevel.store_id,
        StockLevel.stock_item_id,
        StockLevel.on_hand,
        (StockLevel.on_hand < StockItem.reorder_level).label("below_reorder"),
    ).join(StockItem, (StockItem.id == StockLevel.stock_item_id) & (StockItem.tenant_id == StockLevel.tenant_id))
    if store_id is not None:
        statement = statement.where(StockLevel.store_id == store_id)
    total = (await db.execute(select(func.count()).select_from(statement.subquery()))).scalar_one()
    # What runs out comes first.
    order = (
        (StockLevel.on_hand < StockItem.reorder_level).desc(),
        StockItem.name,
        StockLevel.store_id,
        StockLevel.stock_item_id,
    )
    rows = await db.execute(statement.order_by(*order).limit(page.page_size).offset(page.offset))
    return Page.of([StockLevelOut.model_validate(row, from_attributes=True) for row in rows], total, page)


def _depreciation(asset: Asset, today: date) -> AssetDepreciationOut:
    life = asset.useful_life_months
    assert life is not None  # The straight-line filter and the database constraint guarantee this.
    as_of = min(today, asset.disposed_on) if asset.disposed_on is not None else today
    start = asset.purchased_on
    whole_months = (as_of.year - start.year) * 12 + as_of.month - start.month - (as_of.day < start.day)
    months = min(life, max(0, whole_months))
    amount = (asset.purchase_cost - asset.residual_value) * months
    accumulated = (2 * amount + life) // (2 * life)
    return AssetDepreciationOut(
        tenant_id=asset.tenant_id,
        asset_id=asset.id,
        as_of=as_of,
        purchase_cost=asset.purchase_cost,
        residual_value=asset.residual_value,
        accumulated=accumulated,
        book_value=asset.purchase_cost - accumulated,
        currency=asset.currency,
    )


async def depreciations(auth: Authorized, page: PageQuery, asset_id: str | None) -> Page[AssetDepreciationOut]:
    db = auth.ctx.db
    statement = (
        select(Asset, Institution.time_zone)
        .join(Institution, (Institution.id == Asset.institution_id) & (Institution.tenant_id == Asset.tenant_id))
        .where(Asset.depreciation_method == "straight_line")
    )
    if asset_id is not None:
        statement = statement.where(Asset.id == asset_id)
    total = (await db.execute(select(func.count()).select_from(statement.subquery()))).scalar_one()
    rows = await db.execute(statement.order_by(Asset.id).limit(page.page_size).offset(page.offset))
    now = datetime.now(UTC)
    items = [_depreciation(asset, now.astimezone(ZoneInfo(zone)).date()) for asset, zone in rows]
    return Page.of(items, total, page)
