"""Guarded M54 write entry points."""

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from hashlib import sha256
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import guard_of, require
from nexus.modules.m47.service import conflict, own_active_staff
from nexus.modules.m54 import refunds, service, till, writes
from nexus.modules.m54.models import DailyMenu, DemandForecast, MealPlan, MenuItem, PreOrder
from nexus.modules.m54.schemas import (
    DailyMenuIn,
    DailyMenuOut,
    DemandForecastOut,
    ForecastDecisionIn,
    MealPlanIn,
    MealPlanOut,
    MealPlanStatusIn,
    MenuItemIn,
    MenuItemOut,
    PosSaleIn,
    PosSaleOut,
    PosSaleRefundIn,
    PosSaleRefundOut,
    PreOrderIn,
    PreOrderOut,
)
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m85.write_router import _parse

router = APIRouter(prefix="/api/v1", tags=["m54"])
_HEADER = idempotency.HEADER.lower().encode()


def _guard(permission: str) -> Callable[..., AsyncIterator[Writer]]:
    guard = require(permission, "M54")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                staff = None if permission == service.ORDER else await own_active_staff(auth)
                if permission != service.SELL:
                    key = request.headers.get(idempotency.HEADER, "").strip()
                    if not key:
                        raise invalid_field("Idempotency-Key")
                    idempotency.check_key(key)
                    ctx = auth.ctx
                    scope = ("M54", ctx.tenant.tenant_id, ctx.user_id, request.method, request.url.path, key)
                    scoped_key = sha256(repr(scope).encode()).hexdigest()
                    headers.append((_HEADER, scoped_key.encode()))
                    body = await request.body()

                    async def receive() -> Message:
                        return {"type": "http.request", "body": body}

                    scoped = Request({**request.scope, "headers": headers}, receive)
                    await idempotency.claim(ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M54")
                yield Writer(auth, permission, staff)
        except SQLAlchemyError:
            raise ApiError(500, "internal", "Could not save the canteen record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manager = Annotated[Writer, Depends(_guard(service.MANAGE), scope="function")]
Orderer = Annotated[Writer, Depends(_guard(service.ORDER), scope="function")]
Seller = Annotated[Writer, Depends(_guard(service.SELL), scope="function")]


@router.post("/menu-items", status_code=201)
async def add_item(writer: Manager, request: Request) -> MenuItemOut:
    return await writes.add_item(writer, _parse(MenuItemIn, await request.body()))


@router.patch("/menu-items/{row_id}")
async def update_item(writer: Manager, request: Request, row_id: str) -> MenuItemOut:
    row = await service.own_row(writer.auth, MenuItem, row_id, lock=True)
    return await writes.update_item(writer, row, _parse(MenuItemIn, await request.body()))


@router.post("/daily-menus", status_code=201)
async def add_menu(writer: Manager, request: Request) -> DailyMenuOut:
    return await writes.add_menu(writer, _parse(DailyMenuIn, await request.body()))


@router.post("/daily-menus/{row_id}/publish")
async def publish(writer: Manager, row_id: str) -> DailyMenuOut:
    return await writes.publish(writer, await service.own_row(writer.auth, DailyMenu, row_id, lock=True))


@router.post("/meal-plans", status_code=201)
async def add_plan(writer: Manager, request: Request) -> MealPlanOut:
    return await writes.add_plan(writer, _parse(MealPlanIn, await request.body()))


@router.patch("/meal-plans/{row_id}")
async def set_plan(writer: Manager, request: Request, row_id: str) -> MealPlanOut:
    row = await service.own_row(writer.auth, MealPlan, row_id, lock=True)
    return await writes.set_plan(writer, row, _parse(MealPlanStatusIn, await request.body()).status)


@router.post("/pre-orders", status_code=201)
async def place_order(writer: Orderer, request: Request) -> PreOrderOut:
    return await writes.place_order(writer, _parse(PreOrderIn, await request.body()))


@router.post("/pre-orders/{row_id}/cancel")
async def cancel(writer: Orderer, row_id: str) -> PreOrderOut:
    return await writes.cancel(writer, await service.own_row(writer.auth, PreOrder, row_id, lock=True))


@router.post("/demand-forecasts/{row_id}/decide")
async def decide(writer: Manager, request: Request, row_id: str) -> DemandForecastOut:
    row = await service.own_row(writer.auth, DemandForecast, row_id, lock=True)
    if row.decision != "pending":
        raise conflict()
    return await writes.decide(writer, row, _parse(ForecastDecisionIn, await request.body()))


@router.post("/pos-sales", status_code=201)
async def sell(writer: Seller, request: Request, response: Response) -> PosSaleOut:
    cipher: FieldCipher = request.app.state.field_cipher
    row, created = await till.sell(writer, _parse(PosSaleIn, await request.body()), cipher)
    if not created:
        response.status_code = 200
    return await service.sale_out(writer.auth, row, cipher)


@router.post("/pos-sales/{row_id}/refunds", status_code=201)
async def refund(writer: Manager, request: Request, row_id: str) -> PosSaleRefundOut:
    row = await refunds.refund(writer, row_id, _parse(PosSaleRefundIn, await request.body()))
    return await refunds.refund_out(writer.auth, row)
