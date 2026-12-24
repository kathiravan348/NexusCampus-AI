"""Canteen lookup, scope and response assembly."""

from collections.abc import Awaitable, Callable
from typing import cast

from sqlalchemy import Select, func, or_, select

from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.models import Base
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m01.models import Campus
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m14.models import GuardianRelationship
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m54.models import (
    DailyMenu,
    DailyMenuItem,
    DemandForecast,
    MealPlan,
    MenuItem,
    PosSale,
    PosSaleLine,
    PreOrder,
    PreOrderItem,
)
from nexus.modules.m54.schemas import AllergyOverride, DailyMenuOut, PosSaleOut, PreOrderOut, SaleLineOut
from nexus.modules.m60.service import JS_WHITESPACE
from nexus.modules.m61.models import Allergy

READ = "m54.menu.read"
MANAGE = "m54.menu.manage"
ORDER = "m54.preorder.create"
SELL = "m54.pos.sell"


async def own_row[
    Row: (DailyMenu, MenuItem, PosSale, PreOrder, MealPlan, DemandForecast, Campus, Learner, RoleProfile)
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


def own_learners(auth: Authorized) -> Select[str]:
    person = auth.ctx.person_id
    linked = select(GuardianRelationship.learner_person_id).where(GuardianRelationship.guardian_person_id == person)
    return select(Learner.id).where(or_(Learner.person_id == person, Learner.person_id.in_(linked)))


async def own_learner(auth: Authorized, learner_id: str) -> None:
    await own_row(auth, Learner, learner_id)
    if await auth.ctx.db.scalar(own_learners(auth).where(Learner.id == learner_id)) is None:
        raise not_found()


async def items(auth: Authorized, ids: list[str], *, active: bool = False) -> list[MenuItem]:
    rows = [await own_row(auth, MenuItem, item_id) for item_id in ids]
    if active and any(not row.active for row in rows):
        raise conflict()
    return rows


#: Only these may be sold after a person confirmed it. Every other severity blocks the sale (D316).
CONFIRMABLE = frozenset(["mild", "moderate"])


async def allergy_matches(auth: Authorized, learner_id: str, rows: list[MenuItem]) -> set[str]:
    """Severities of the learner's allergies that these items touch."""
    tags = {tag for row in rows for tag in row.allergen_tags}
    allergies = await auth.ctx.db.execute(
        select(Allergy.allergen_tags, Allergy.severity).where(Allergy.learner_id == learner_id)
    )
    return {severity for allergens, severity in allergies.all() if tags.intersection(allergens)}


async def menu_ids(auth: Authorized, row_id: str) -> list[str]:
    return list(
        await auth.ctx.db.scalars(
            select(DailyMenuItem.item_id).where(DailyMenuItem.daily_menu_id == row_id).order_by(DailyMenuItem.position)
        )
    )


def values(row: Base, schema: type[Contract], *exclude: str) -> dict[str, object]:
    return {name: getattr(row, name) for name in schema.model_fields if name not in exclude}


async def menu_out(auth: Authorized, row: DailyMenu) -> DailyMenuOut:
    return DailyMenuOut.model_validate(
        {**values(row, DailyMenuOut, "item_ids"), "item_ids": await menu_ids(auth, row.id)}
    )


async def order_out(auth: Authorized, row: PreOrder) -> PreOrderOut:
    ids = list(
        await auth.ctx.db.scalars(
            select(PreOrderItem.item_id).where(PreOrderItem.pre_order_id == row.id).order_by(PreOrderItem.position)
        )
    )
    return PreOrderOut.model_validate({**values(row, PreOrderOut, "item_ids"), "item_ids": ids})


async def sale_out(auth: Authorized, row: PosSale, cipher: FieldCipher) -> PosSaleOut:
    lines = await auth.ctx.db.scalars(
        select(PosSaleLine).where(PosSaleLine.pos_sale_id == row.id).order_by(PosSaleLine.position)
    )
    override = None
    if row.override_reason is not None:
        try:
            plain = await cipher.decrypt(
                key_name(row.tenant_id, "field_health"),
                "pos_sales.override_reason",
                row.override_reason,
            )
            if not plain or plain.strip(JS_WHITESPACE) != plain or len(plain.encode("utf-16-le")) > 600:
                raise ValueError("Invalid sealed field")
            override = AllergyOverride(reason=plain, by_staff_profile_id=cast(str, row.override_by_staff_profile_id))
        except (FieldUnreadable, KeyDestroyed, ValueError):
            raise ApiError(500, "internal", "Could not read the sale.") from None
    return PosSaleOut.model_validate(
        {
            **values(row, PosSaleOut, "lines", "allergy_override"),
            "lines": [SaleLineOut.model_validate(line, from_attributes=True) for line in lines],
            "allergy_override": override,
        }
    )


async def mapped_page[Row, Out: Contract](
    auth: Authorized, stmt: Select[Row], page: PageQuery, mapper: Callable[[Authorized, Row], Awaitable[Out]]
) -> Page[Out]:
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(stmt.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(stmt.limit(page.page_size).offset(page.offset))
    return Page.of([await mapper(auth, row) for row in rows], total, page)
