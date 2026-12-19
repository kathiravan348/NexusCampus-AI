"""Shop scope and response assembly."""

from sqlalchemy import Select, or_, select

from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Campus
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import not_found
from nexus.modules.m54.service import own_learners as own_learners
from nexus.modules.m54.service import values
from nexus.modules.m55.models import (
    RestockSuggestion,
    ShopOrder,
    ShopOrderLine,
    ShopProduct,
    ShopSale,
    ShopSaleLine,
    ShopVariant,
)
from nexus.modules.m55.schemas import LineOut, OrderOut, SaleOut
from nexus.modules.m56.models import Wallet, WalletEntry
from nexus.modules.m57.models import StockItem

READ = "m55.store.read"
MANAGE = "m55.store.manage"
ORDER = "m55.order.create"
SELL = "m55.pos.sell"


async def own_row[
    Row: (
        Campus,
        Learner,
        RoleProfile,
        StockItem,
        Wallet,
        WalletEntry,
        ShopProduct,
        ShopVariant,
        ShopOrder,
        ShopSale,
        RestockSuggestion,
    )
](auth: Authorized, model: type[Row], row_id: str, *, lock: bool = False) -> Row:
    if "\x00" in row_id:
        raise not_found()
    stmt = select(model).where(model.id == row_id, model.tenant_id == auth.ctx.tenant.tenant_id)
    if lock:
        stmt = stmt.with_for_update()
    row = await auth.ctx.db.scalar(stmt)
    if row is None:
        raise not_found()
    return row


def scoped_orders(auth: Authorized) -> Select[ShopOrder]:
    stmt = select(ShopOrder).where(ShopOrder.tenant_id == auth.ctx.tenant.tenant_id)
    if not auth.grants.has(MANAGE):
        stmt = stmt.where(
            or_(ShopOrder.placed_by_person_id == auth.ctx.person_id, ShopOrder.learner_id.in_(own_learners(auth)))
        )
    return stmt


async def scoped_order(auth: Authorized, row_id: str, *, lock: bool = False) -> ShopOrder:
    if "\x00" in row_id:
        raise not_found()
    stmt = scoped_orders(auth).where(ShopOrder.id == row_id)
    if lock:
        stmt = stmt.with_for_update()
    row = await auth.ctx.db.scalar(stmt)
    if row is None:
        raise not_found()
    return row


async def order_out(auth: Authorized, row: ShopOrder) -> OrderOut:
    lines = await auth.ctx.db.scalars(
        select(ShopOrderLine).where(ShopOrderLine.order_id == row.id).order_by(ShopOrderLine.position)
    )
    return OrderOut.model_validate(
        {
            **values(row, OrderOut, "lines", "provider_reference"),
            "provider_reference": row.provider_reference if auth.grants.has(MANAGE) else None,
            "lines": [LineOut.model_validate(line, from_attributes=True) for line in lines],
        }
    )


async def sale_out(auth: Authorized, row: ShopSale) -> SaleOut:
    lines = await auth.ctx.db.scalars(
        select(ShopSaleLine).where(ShopSaleLine.sale_id == row.id).order_by(ShopSaleLine.position)
    )
    return SaleOut.model_validate(
        {
            **values(row, SaleOut, "lines"),
            "lines": [LineOut.model_validate(line, from_attributes=True) for line in lines],
        }
    )
