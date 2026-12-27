"""M54 read routes."""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import read_page
from nexus.modules.m54 import refunds, service
from nexus.modules.m54.models import DailyMenu, DemandForecast, MealPlan, MenuItem, PosSale, PosSaleRefund, PreOrder
from nexus.modules.m54.schemas import (
    DailyMenuOut,
    DemandForecastOut,
    MealPlanOut,
    MenuItemOut,
    PosSaleOut,
    PosSaleRefundOut,
    PreOrderOut,
)
from nexus.modules.m56.service import filter_value
from nexus.modules.m60.service import invalid_query

router = APIRouter(prefix="/api/v1", tags=["m54"])
Read = Annotated[Authorized, Depends(require(service.READ, "M54"), scope="function")]
Manage = Annotated[Authorized, Depends(require(service.MANAGE, "M54"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
MenuFilter = Annotated[str | None, Query(alias="dailyMenuId")]


@router.get("/menu-items")
async def menu_items(
    auth: Read, page: Paging, category: str | None = None, active: str | None = None
) -> Page[MenuItemOut]:
    category = filter_value(category, "category", ("main", "side", "snack", "drink", "dessert"))
    active = filter_value(active, "active", ("true", "false"))
    stmt = select(MenuItem).order_by(MenuItem.id)
    if category is not None:
        stmt = stmt.where(MenuItem.category == category)
    if active is not None:
        stmt = stmt.where(MenuItem.active == (active == "true"))
    return await read_page(auth, stmt, MenuItemOut, page)


@router.get("/daily-menus")
async def daily_menus(
    auth: Read,
    page: Paging,
    service_filter: Annotated[str | None, Query(alias="service")] = None,
    from_date: Annotated[str | None, Query(alias="from")] = None,
) -> Page[DailyMenuOut]:
    service_filter = filter_value(service_filter, "service", ("breakfast", "lunch", "snack", "dinner"))
    from_date = filter_value(from_date, "from")
    stmt = select(DailyMenu).order_by(DailyMenu.date.desc(), DailyMenu.id)
    if service_filter is not None:
        stmt = stmt.where(DailyMenu.service == service_filter)
    if from_date is not None:
        try:
            day = date.fromisoformat(from_date)
            if day.isoformat() != from_date:
                raise ValueError()
        except ValueError:
            raise invalid_query("from", "Invalid filter value") from None
        stmt = stmt.where(DailyMenu.date >= day)
    return await service.mapped_page(auth, stmt, page, service.menu_out)


@router.get("/daily-menus/{row_id}")
async def daily_menu(auth: Read, row_id: str) -> DailyMenuOut:
    return await service.menu_out(auth, await service.own_row(auth, DailyMenu, row_id))


@router.get("/meal-plans")
async def meal_plans(auth: Read, page: Paging, status: str | None = None) -> Page[MealPlanOut]:
    status = filter_value(status, "status", ("active", "paused", "ended"))
    stmt = select(MealPlan).order_by(MealPlan.starts_on.desc(), MealPlan.id)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(MealPlan.learner_id.in_(service.own_learners(auth)))
    if status is not None:
        stmt = stmt.where(MealPlan.status == status)
    return await read_page(auth, stmt, MealPlanOut, page)


@router.get("/pre-orders")
async def pre_orders(
    auth: Read, page: Paging, status: str | None = None, daily_menu_id: MenuFilter = None
) -> Page[PreOrderOut]:
    status = filter_value(status, "status", ("placed", "collected", "cancelled", "refused_allergy"))
    daily_menu_id = filter_value(daily_menu_id, "dailyMenuId")
    stmt = select(PreOrder).order_by(PreOrder.created_at.desc(), PreOrder.id)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(PreOrder.learner_id.in_(service.own_learners(auth)))
    if status is not None:
        stmt = stmt.where(PreOrder.status == status)
    if daily_menu_id is not None:
        stmt = stmt.where(PreOrder.daily_menu_id == daily_menu_id)
    return await service.mapped_page(auth, stmt, page, service.order_out)


@router.get("/pos-sales")
async def pos_sales(auth: Manage, page: Paging, request: Request, payment: str | None = None) -> Page[PosSaleOut]:
    payment = filter_value(payment, "payment", ("wallet", "cash", "meal_plan"))
    stmt = select(PosSale).order_by(PosSale.at.desc(), PosSale.id)
    if payment is not None:
        stmt = stmt.where(PosSale.payment == payment)
    cipher: FieldCipher = request.app.state.field_cipher

    async def mapper(auth: Authorized, row: PosSale) -> PosSaleOut:
        return await service.sale_out(auth, row, cipher)

    return await service.mapped_page(auth, stmt, page, mapper)


@router.get("/pos-sale-refunds")
async def pos_sale_refunds(
    auth: Manage, page: Paging, sale_id: Annotated[str | None, Query(alias="saleId")] = None
) -> Page[PosSaleRefundOut]:
    sale_id = filter_value(sale_id, "saleId")
    stmt = select(PosSaleRefund).order_by(PosSaleRefund.at.desc(), PosSaleRefund.id)
    if sale_id is not None:
        stmt = stmt.where(PosSaleRefund.pos_sale_id == sale_id)
    return await service.mapped_page(auth, stmt, page, refunds.refund_out)


@router.get("/demand-forecasts")
async def demand_forecasts(
    auth: Manage, page: Paging, decision: str | None = None, daily_menu_id: MenuFilter = None
) -> Page[DemandForecastOut]:
    decision = filter_value(decision, "decision", ("pending", "accepted", "edited", "rejected"))
    daily_menu_id = filter_value(daily_menu_id, "dailyMenuId")
    stmt = select(DemandForecast).order_by(DemandForecast.created_at.desc(), DemandForecast.id)
    if decision is not None:
        stmt = stmt.where(DemandForecast.decision == decision)
    if daily_menu_id is not None:
        stmt = stmt.where(DemandForecast.daily_menu_id == daily_menu_id)
    return await read_page(auth, stmt, DemandForecastOut, page)
