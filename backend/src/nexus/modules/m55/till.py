"""Append-only shop till sales and returns."""

from collections import defaultdict
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from pydantic.alias_generators import to_camel
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from nexus.modules.m01.models import Campus
from nexus.modules.m47.service import conflict
from nexus.modules.m55 import service
from nexus.modules.m55.models import ShopSale, ShopSaleLine, ShopVariant
from nexus.modules.m55.schemas import SaleIn, SaleOut
from nexus.modules.m55.stock import move_stock
from nexus.modules.m56.ledger import check_limit, post_entry
from nexus.modules.m56.models import Wallet, WalletEntry
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.writes import _constraint_name


async def check_return(writer: Writer, data: SaleIn) -> None:
    if data.returns_sale_id is None:
        return
    auth = writer.auth
    db = auth.ctx.db
    scope = f"m55-return:{auth.ctx.tenant.tenant_id}:{data.returns_sale_id}"
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(scope, 0))))
    original = await service.own_row(auth, ShopSale, data.returns_sale_id)
    if (
        original.kind != "sale"
        or original.payment != data.payment
        or original.currency != data.currency
        or original.campus_id != data.campus_id
    ):
        raise conflict()
    if original.wallet_entry_id is not None:
        entry = await service.own_row(auth, WalletEntry, original.wallet_entry_id)
        if entry.wallet_id != data.wallet_id:
            raise conflict()
    sales = select(ShopSale.id).where((ShopSale.id == original.id) | (ShopSale.returns_sale_id == original.id))
    lines = await db.scalars(select(ShopSaleLine).where(ShopSaleLine.sale_id.in_(sales)))
    remaining: dict[tuple[str, int], int] = defaultdict(int)
    for line in lines:
        remaining[line.variant_id, line.unit_price] += line.quantity
    for incoming in data.lines:
        remaining[incoming.variant_id, incoming.unit_price] += incoming.quantity
    if any(quantity < 0 for quantity in remaining.values()):
        raise conflict()


async def sell(writer: Writer, data: SaleIn) -> tuple[ShopSale, bool]:
    auth = writer.auth
    db = auth.ctx.db
    scope = f"m55:{auth.ctx.tenant.tenant_id}:{data.client_id}"
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(scope, 0))))

    async def saved() -> ShopSale | None:
        existing = await db.scalar(select(ShopSale).where(ShopSale.client_id == data.client_id))
        if existing is not None and existing.device_id != data.device_id:
            raise conflict()
        return existing

    existing = await saved()
    if existing is not None:
        return existing, False
    if data.at > datetime.now(UTC) + timedelta(minutes=5):
        raise conflict()
    await service.own_row(auth, Campus, data.campus_id)
    for line in data.lines:
        variant = await service.own_row(auth, ShopVariant, line.variant_id)
        if variant.currency != data.currency:
            raise conflict()
    await check_return(writer, data)
    row_id = f"shop-sale-{uuid4()}"
    try:
        async with db.begin_nested():
            entry_id = None
            if data.wallet_id is not None:
                wallet = await service.own_row(auth, Wallet, data.wallet_id, lock=True)
                if data.kind == "sale":
                    await check_limit(writer, wallet, "store", data.total, data.at)
                entry = await post_entry(
                    writer,
                    wallet,
                    "purchase" if data.kind == "sale" else "refund",
                    -data.total,
                    source=("M55", row_id),
                    recorder=writer.staff_id,
                    client_id=data.client_id,
                    device_id=data.device_id,
                    currency=data.currency,
                    at=data.at,
                )
                entry_id = entry.id
            row = ShopSale(
                id=row_id,
                tenant_id=auth.ctx.tenant.tenant_id,
                wallet_entry_id=entry_id,
                recorded_by_staff_profile_id=writer.staff_id,
                **data.model_dump(exclude={"lines", "wallet_id"}),
            )
            db.add(row)
            await db.flush()
            db.add_all(
                [
                    ShopSaleLine(tenant_id=row.tenant_id, sale_id=row.id, position=position, **line.model_dump())
                    for position, line in enumerate(data.lines)
                ]
            )
            await db.flush()
            await move_stock(writer, data.lines, "issue" if data.kind == "sale" else "receipt", row.id, data.at)
    except IntegrityError as exc:
        if _constraint_name(exc) in ("uq_shop_sales_client_id", "uq_wallet_entries_tenant_client_id"):
            existing = await saved()
            if existing is not None:
                return existing, False
            raise conflict() from None
        raise
    await writer.audit("shopSale", row.id, *(to_camel(name) for name in SaleOut.model_fields))
    return row, True
