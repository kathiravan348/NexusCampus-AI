"""M43 store endpoints."""

from collections.abc import Callable, Coroutine
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from fastapi.routing import APIRoute

from nexus.core.idempotency import HEADER
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m43 import service
from nexus.modules.m43.models import Affiliate, AffiliateConversion, Coupon, StoreOrder, StoreProduct, StoreSubscription
from nexus.modules.m43.schemas import (
    AffiliateConversionOut,
    AffiliateOut,
    CouponActiveIn,
    CouponOut,
    StoreOrderOut,
    StoreProductOut,
    StoreSubscriptionOut,
)


class StoreRoute(APIRoute):
    def get_route_handler(self) -> Callable[[Request], Coroutine[object, object, Response]]:
        handle = super().get_route_handler()
        if self.methods is None or "POST" not in self.methods:
            return handle

        async def store_write(request: Request) -> Response:
            # D110 uses row-level replay after staff and target checks, without a cached PII response.
            request.state.m43_request_key = request.headers.get(HEADER)
            scope = {
                **request.scope,
                "headers": [(name, value) for name, value in request.scope["headers"] if name != b"idempotency-key"],
            }
            return await handle(Request(scope, receive=request.receive))

        return store_write


router = APIRouter(prefix="/api/v1", tags=["m43 store"], route_class=StoreRoute)
StoreReader = Annotated[Authorized, Depends(require(service.STORE_READ, "M43"), scope="function")]
OrderReader = Annotated[Authorized, Depends(require(service.ORDER_READ, "M43"), scope="function")]
Manager = Annotated[Authorized, Depends(require(service.MANAGE, "M43"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]


@router.get("/store-products")
async def products(auth: StoreReader, page: Paging) -> Page[StoreProductOut]:
    return await service.page(auth, page, StoreProduct, StoreProductOut)


@router.get("/store-products/{product_id}")
async def product(auth: StoreReader, product_id: str) -> StoreProductOut:
    row = await service.detail(auth, StoreProduct, product_id)
    return StoreProductOut.model_validate(row, from_attributes=True)


@router.get("/coupons")
async def coupons(auth: StoreReader, page: Paging) -> Page[CouponOut]:
    return await service.page(auth, page, Coupon, CouponOut)


@router.get("/store-orders")
async def orders(auth: OrderReader, page: Paging) -> Page[StoreOrderOut]:
    return await service.page(auth, page, StoreOrder, StoreOrderOut)


@router.get("/store-orders/{order_id}")
async def order(auth: OrderReader, order_id: str) -> StoreOrderOut:
    row = await service.detail(auth, StoreOrder, order_id)
    return StoreOrderOut.model_validate(row, from_attributes=True)


@router.get("/store-subscriptions")
async def subscriptions(auth: OrderReader, page: Paging) -> Page[StoreSubscriptionOut]:
    return await service.page(auth, page, StoreSubscription, StoreSubscriptionOut)


@router.get("/affiliates")
async def affiliates(auth: Manager, page: Paging) -> Page[AffiliateOut]:
    return await service.page(auth, page, Affiliate, AffiliateOut)


@router.get("/affiliate-conversions")
async def conversions(auth: Manager, page: Paging) -> Page[AffiliateConversionOut]:
    return await service.page(auth, page, AffiliateConversion, AffiliateConversionOut)


async def _store_writer(auth: StoreReader) -> service.Writer:
    return await service.writer(auth)


async def _order_writer(auth: OrderReader) -> service.Writer:
    return await service.writer(auth)


StoreWriter = Annotated[service.Writer, Depends(_store_writer)]
OrderWriter = Annotated[service.Writer, Depends(_order_writer)]


@router.post("/store-products/{product_id}/publish")
async def publish(w: StoreWriter, product_id: str, request: Request) -> StoreProductOut:
    row = await service.change_product(w, product_id, request.state.m43_request_key, publish=True)
    return StoreProductOut.model_validate(row, from_attributes=True)


@router.post("/store-products/{product_id}/archive")
async def archive(w: StoreWriter, product_id: str, request: Request) -> StoreProductOut:
    row = await service.change_product(w, product_id, request.state.m43_request_key, publish=False)
    return StoreProductOut.model_validate(row, from_attributes=True)


@router.post(
    "/coupons/{coupon_id}/active",
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"application/json": {"schema": CouponActiveIn.model_json_schema()}},
        }
    },
)
async def switch_coupon(w: StoreWriter, coupon_id: str, request: Request) -> CouponOut:
    row = await service.switch_coupon(w, coupon_id, request.state.m43_request_key, await request.body())
    return CouponOut.model_validate(row, from_attributes=True)


@router.post("/store-orders/{order_id}/refund")
async def refund(w: OrderWriter, order_id: str, request: Request) -> StoreOrderOut:
    row = await service.refund(w, order_id, request.state.m43_request_key)
    return StoreOrderOut.model_validate(row, from_attributes=True)
