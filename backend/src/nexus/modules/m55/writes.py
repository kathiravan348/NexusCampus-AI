"""Catalogue and restock decisions."""

from datetime import UTC, datetime
from uuid import uuid4

from pydantic.alias_generators import to_camel
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from nexus.modules.m01.models import Campus
from nexus.modules.m47.service import conflict
from nexus.modules.m55 import service
from nexus.modules.m55.models import RestockSuggestion, ShopProduct, ShopVariant
from nexus.modules.m55.schemas import (
    DecisionIn,
    ProductIn,
    ProductOut,
    ProductPatch,
    RestockOut,
    VariantIn,
    VariantOut,
    VariantPatch,
)
from nexus.modules.m56.writes import Writer
from nexus.modules.m57.models import InventoryStore, StockItem
from nexus.modules.m60.writes import _constraint_name, invalid_field


async def product(writer: Writer, body: ProductIn | ProductPatch, row: ShopProduct | None = None) -> ProductOut:
    auth = writer.auth
    if body.campus_id is not None:
        await service.own_row(auth, Campus, body.campus_id)
    data = body.model_dump(exclude_unset=True)
    now = datetime.now(UTC)
    if row is None:
        row = ShopProduct(
            id=f"shop-product-{uuid4()}", tenant_id=auth.ctx.tenant.tenant_id, created_at=now, updated_at=now, **data
        )
        auth.ctx.db.add(row)
    else:
        for name, value in data.items():
            setattr(row, name, value)
        row.updated_at = now
    await writer.audit("shopProduct", row.id, *(to_camel(name) for name in data))
    return ProductOut.model_validate(row, from_attributes=True)


async def variant(
    writer: Writer, body: VariantIn | VariantPatch, product_id: str, row: ShopVariant | None = None
) -> VariantOut:
    auth = writer.auth
    data = body.model_dump(exclude_unset=True)
    if body.stock_store_id is not None:
        stock_item_id = row.stock_item_id if row is not None else None
        if isinstance(body, VariantIn):
            stock_item_id = body.stock_item_id
        store = await auth.ctx.db.get(InventoryStore, body.stock_store_id)
        if stock_item_id is None or store is None or not store.active or store.tenant_id != auth.ctx.tenant.tenant_id:
            raise invalid_field("stockStoreId")
    if row is None:
        row = ShopVariant(
            id=f"shop-variant-{uuid4()}", tenant_id=auth.ctx.tenant.tenant_id, product_id=product_id, **data
        )
    else:
        for name, value in data.items():
            setattr(row, name, value)
    if row.stock_item_id is not None:
        await service.own_row(auth, StockItem, row.stock_item_id)
    existing = await auth.ctx.db.scalar(
        select(ShopVariant.id).where(ShopVariant.sku == row.sku, ShopVariant.id != row.id)
    )
    if existing is not None:
        raise conflict()
    try:
        auth.ctx.db.add(row)
        await writer.audit("shopVariant", row.id, *(to_camel(name) for name in data))
    except IntegrityError as exc:
        if _constraint_name(exc) == "uq_shop_variants_sku":
            raise conflict() from None
        raise
    return VariantOut.model_validate(row, from_attributes=True)


async def decide(writer: Writer, row: RestockSuggestion, body: DecisionIn) -> RestockOut:
    if body.lines is not None:
        for line in body.lines:
            await service.own_row(writer.auth, ShopVariant, line.variant_id)
        row.lines = [line.model_dump(by_alias=True) for line in body.lines]
    row.decision = body.decision
    row.decided_at = datetime.now(UTC)
    row.decided_by_staff_profile_id = writer.staff_id
    await writer.audit(
        "restockSuggestion",
        row.id,
        *(to_camel(name) for name in body.model_fields_set),
        "decidedByStaffProfileId",
        "decidedAt",
    )
    return RestockOut.model_validate(row, from_attributes=True)
