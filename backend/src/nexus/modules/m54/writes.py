"""Canteen writes within the authorized transaction."""

from datetime import UTC, datetime
from uuid import uuid4

from pydantic.alias_generators import to_camel

from nexus.modules.m01.models import Campus
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict
from nexus.modules.m54 import service
from nexus.modules.m54.models import (
    DailyMenu,
    DailyMenuItem,
    DemandForecast,
    MealPlan,
    MenuItem,
    PreOrder,
    PreOrderItem,
)
from nexus.modules.m54.schemas import (
    DailyMenuIn,
    DailyMenuOut,
    DemandForecastOut,
    ForecastDecisionIn,
    MealPlanIn,
    MealPlanOut,
    MenuItemIn,
    MenuItemOut,
    PreOrderIn,
    PreOrderOut,
)
from nexus.modules.m56.writes import Writer
from nexus.modules.m61.service import tenant_date


async def add_item(writer: Writer, body: MenuItemIn) -> MenuItemOut:
    now = datetime.now(UTC)
    row = MenuItem(
        id=f"menu-item-{uuid4()}",
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        created_at=now,
        updated_at=now,
        **body.model_dump(),
    )
    writer.auth.ctx.db.add(row)
    await writer.audit("menuItem", row.id, *(to_camel(name) for name in MenuItemOut.model_fields))
    return MenuItemOut.model_validate(row, from_attributes=True)


async def update_item(writer: Writer, row: MenuItem, body: MenuItemIn) -> MenuItemOut:
    for name, value in body.model_dump().items():
        setattr(row, name, value)
    row.updated_at = datetime.now(UTC)
    await writer.audit("menuItem", row.id, *(to_camel(name) for name in MenuItemIn.model_fields), "updatedAt")
    return MenuItemOut.model_validate(row, from_attributes=True)


async def add_menu(writer: Writer, body: DailyMenuIn) -> DailyMenuOut:
    auth = writer.auth
    await service.own_row(auth, Campus, body.campus_id)
    await service.items(auth, body.item_ids, active=True)
    row = DailyMenu(
        id=f"daily-menu-{uuid4()}",
        tenant_id=auth.ctx.tenant.tenant_id,
        published_at=None,
        **body.model_dump(exclude={"item_ids"}),
    )
    auth.ctx.db.add(row)
    await auth.ctx.db.flush()
    auth.ctx.db.add_all(
        [
            DailyMenuItem(tenant_id=row.tenant_id, daily_menu_id=row.id, position=position, item_id=item)
            for position, item in enumerate(body.item_ids)
        ]
    )
    await writer.audit("dailyMenu", row.id, *(to_camel(name) for name in DailyMenuOut.model_fields))
    return await service.menu_out(auth, row)


async def publish(writer: Writer, row: DailyMenu) -> DailyMenuOut:
    if row.published_at is not None:
        raise conflict()
    await service.items(writer.auth, await service.menu_ids(writer.auth, row.id), active=True)
    row.published_at = datetime.now(UTC)
    await writer.audit("dailyMenu", row.id, "publishedAt")
    return await service.menu_out(writer.auth, row)


async def add_plan(writer: Writer, body: MealPlanIn) -> MealPlanOut:
    await service.own_row(writer.auth, Learner, body.learner_id)
    row = MealPlan(
        id=f"meal-plan-{uuid4()}",
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        status="active",
        **body.model_dump(),
    )
    writer.auth.ctx.db.add(row)
    await writer.audit("mealPlan", row.id, *(to_camel(name) for name in MealPlanOut.model_fields))
    return MealPlanOut.model_validate(row, from_attributes=True)


async def set_plan(writer: Writer, row: MealPlan, status: str) -> MealPlanOut:
    row.status = status
    await writer.audit("mealPlan", row.id, "status")
    return MealPlanOut.model_validate(row, from_attributes=True)


async def place_order(writer: Writer, body: PreOrderIn) -> PreOrderOut:
    auth = writer.auth
    await service.own_learner(auth, body.learner_id)
    menu = await service.own_row(auth, DailyMenu, body.daily_menu_id)
    now = datetime.now(UTC)
    if menu.published_at is None or menu.date < await tenant_date(auth, now):
        raise conflict()
    items = await service.items(auth, body.item_ids, active=True)
    menu_items = await service.menu_ids(auth, menu.id)
    if any(item.id not in menu_items for item in items):
        raise conflict()
    matched = await service.allergy_matches(auth, body.learner_id, items)
    row = PreOrder(
        id=f"pre-order-{uuid4()}",
        tenant_id=auth.ctx.tenant.tenant_id,
        placed_by_person_id=auth.ctx.person_id,
        status="refused_allergy" if matched else "placed",
        created_at=now,
        updated_at=now,
        **body.model_dump(exclude={"item_ids"}),
    )
    auth.ctx.db.add(row)
    await auth.ctx.db.flush()
    auth.ctx.db.add_all(
        [
            PreOrderItem(tenant_id=row.tenant_id, pre_order_id=row.id, position=position, item_id=item)
            for position, item in enumerate(body.item_ids)
        ]
    )
    await writer.audit("preOrder", row.id, *(to_camel(name) for name in PreOrderOut.model_fields))
    return await service.order_out(auth, row)


async def cancel(writer: Writer, row: PreOrder) -> PreOrderOut:
    await service.own_learner(writer.auth, row.learner_id)
    if row.status != "placed":
        raise conflict()
    row.status = "cancelled"
    row.updated_at = datetime.now(UTC)
    await writer.audit("preOrder", row.id, "status", "updatedAt")
    return await service.order_out(writer.auth, row)


async def decide(writer: Writer, row: DemandForecast, body: ForecastDecisionIn) -> DemandForecastOut:
    fields = ["decision", "decidedAt", "decidedByStaffProfileId"]
    if body.lines is not None:
        menu_ids = await service.menu_ids(writer.auth, row.daily_menu_id)
        for line in body.lines:
            await service.own_row(writer.auth, MenuItem, line.item_id)
            if line.item_id not in menu_ids:
                raise conflict()
        row.lines = [line.model_dump(by_alias=True) for line in body.lines]
        fields.append("lines")
    row.decision = body.decision
    row.decided_at = datetime.now(UTC)
    row.decided_by_staff_profile_id = writer.staff_id
    await writer.audit("demandForecast", row.id, *fields)
    return DemandForecastOut.model_validate(row, from_attributes=True)
