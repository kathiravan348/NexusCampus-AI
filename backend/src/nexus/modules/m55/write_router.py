"""Guarded shop writes."""

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from hashlib import sha256
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import guard_of, require
from nexus.modules.m47.service import conflict, forbidden, own_active_staff
from nexus.modules.m55 import orders, service, till, writes
from nexus.modules.m55.models import RestockSuggestion, ShopProduct, ShopVariant
from nexus.modules.m55.schemas import (
    DecisionIn,
    OrderIn,
    OrderOut,
    OrderStatusIn,
    ProductIn,
    ProductOut,
    ProductPatch,
    RestockOut,
    SaleIn,
    SaleOut,
    VariantIn,
    VariantOut,
    VariantPatch,
)
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m85.write_router import _parse

router = APIRouter(prefix="/api/v1", tags=["m55"])
_HEADER = idempotency.HEADER.lower().encode()


def _guard(*permissions: str) -> Callable[..., AsyncIterator[Writer]]:
    guard = require(permissions[0] if len(permissions) == 1 else None, "M55")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                permission = next((p for p in permissions if auth.grants.has(p)), None)
                if permission is None:
                    raise forbidden()
                try:
                    staff = await own_active_staff(auth)
                except ApiError:
                    if permission != service.ORDER or auth.grants.has(service.MANAGE):
                        raise
                    staff = None
                if permission != service.SELL:
                    key = request.headers.get(idempotency.HEADER, "").strip()
                    if not key:
                        raise invalid_field("Idempotency-Key")
                    idempotency.check_key(key)
                    ctx = auth.ctx
                    scope = ("M55", ctx.tenant.tenant_id, ctx.user_id, request.method, request.url.path, key)
                    headers.append((_HEADER, sha256(repr(scope).encode()).hexdigest().encode()))
                    body = await request.body()

                    async def receive() -> Message:
                        return {"type": "http.request", "body": body}

                    scoped = Request({**request.scope, "headers": headers}, receive)
                    try:
                        await idempotency.claim(ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M55")
                    except idempotency.Replay as replay:
                        if request.url.path.startswith("/api/v1/shop-orders") and isinstance(replay.body, dict):
                            await service.scoped_order(auth, replay.body["id"])
                            if not auth.grants.has(service.MANAGE):
                                replay.body["providerReference"] = None
                        raise idempotency.Replay(200, replay.body) from None
                yield Writer(auth, permission, staff)
        except SQLAlchemyError:
            raise ApiError(500, "internal", "Could not save the shop record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manager = Annotated[Writer, Depends(_guard(service.MANAGE), scope="function")]
Orderer = Annotated[Writer, Depends(_guard(service.ORDER, service.MANAGE), scope="function")]
Canceller = Annotated[Writer, Depends(_guard(service.MANAGE, service.ORDER), scope="function")]
Seller = Annotated[Writer, Depends(_guard(service.SELL), scope="function")]


@router.post("/shop-products", status_code=201)
async def add_product(writer: Manager, request: Request) -> ProductOut:
    return await writes.product(writer, _parse(ProductIn, await request.body()))


@router.patch("/shop-products/{row_id}")
async def patch_product(writer: Manager, request: Request, row_id: str) -> ProductOut:
    row = await service.own_row(writer.auth, ShopProduct, row_id, lock=True)
    return await writes.product(writer, _parse(ProductPatch, await request.body()), row)


@router.post("/shop-products/{row_id}/variants", status_code=201)
async def add_variant(writer: Manager, request: Request, row_id: str) -> VariantOut:
    row = await service.own_row(writer.auth, ShopProduct, row_id)
    return await writes.variant(writer, _parse(VariantIn, await request.body()), row.id)


@router.patch("/shop-variants/{row_id}")
async def patch_variant(writer: Manager, request: Request, row_id: str) -> VariantOut:
    row = await service.own_row(writer.auth, ShopVariant, row_id, lock=True)
    return await writes.variant(writer, _parse(VariantPatch, await request.body()), row.product_id, row)


@router.post("/restock-suggestions/{row_id}/decide")
async def decide(writer: Manager, request: Request, row_id: str) -> RestockOut:
    row = await service.own_row(writer.auth, RestockSuggestion, row_id, lock=True)
    if row.decision != "pending":
        raise conflict()
    return await writes.decide(writer, row, _parse(DecisionIn, await request.body()))


@router.post("/shop-orders", status_code=201)
async def place(writer: Orderer, request: Request) -> OrderOut:
    return await orders.place(writer, _parse(OrderIn, await request.body()))


@router.post("/shop-orders/{row_id}/cancel")
async def cancel(writer: Canceller, row_id: str) -> OrderOut:
    return await orders.update(writer, await service.scoped_order(writer.auth, row_id, lock=True), "cancelled")


@router.patch("/shop-orders/{row_id}")
async def update(writer: Manager, request: Request, row_id: str) -> OrderOut:
    row = await service.scoped_order(writer.auth, row_id, lock=True)
    return await orders.update(writer, row, _parse(OrderStatusIn, await request.body()).status)


@router.post("/shop-sales", status_code=201)
async def sell(writer: Seller, request: Request, response: Response) -> SaleOut:
    row, created = await till.sell(writer, _parse(SaleIn, await request.body()))
    if not created:
        response.status_code = 200
    return await service.sale_out(writer.auth, row)
