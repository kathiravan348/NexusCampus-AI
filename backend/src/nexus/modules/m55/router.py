"""M55 read routes."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_, select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import not_found, read_page
from nexus.modules.m54.service import mapped_page
from nexus.modules.m55 import service
from nexus.modules.m55.models import RestockSuggestion, ShopOrder, ShopProduct, ShopSale, ShopVariant
from nexus.modules.m55.schemas import OrderOut, ProductOut, RestockOut, SaleOut, VariantOut
from nexus.modules.m56.service import filter_value

router = APIRouter(prefix="/api/v1", tags=["m55"])
Read = Annotated[Authorized, Depends(require(service.READ, "M55"), scope="function")]
Manage = Annotated[Authorized, Depends(require(service.MANAGE, "M55"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
CampusFilter = Annotated[str | None, Query(alias="campusId")]


@router.get("/shop-products")
async def products(
    auth: Read, page: Paging, category: str | None = None, campus_id: CampusFilter = None, active: str | None = None
) -> Page[ProductOut]:
    category = filter_value(category, "category", ("uniform", "books", "stationery", "kit", "sports", "other"))
    campus_id = filter_value(campus_id, "campusId")
    active = filter_value(active, "active", ("true", "false"))
    stmt = select(ShopProduct).order_by(ShopProduct.name, ShopProduct.id)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(ShopProduct.active)
    if category is not None:
        stmt = stmt.where(ShopProduct.category == category)
    if campus_id is not None:
        stmt = stmt.where(or_(ShopProduct.campus_id == campus_id, ShopProduct.campus_id.is_(None)))
    if active is not None:
        stmt = stmt.where(ShopProduct.active == (active == "true"))
    return await read_page(auth, stmt, ProductOut, page)


@router.get("/shop-products/{row_id}/variants")
async def variants(auth: Read, page: Paging, row_id: str) -> Page[VariantOut]:
    product = await service.own_row(auth, ShopProduct, row_id)
    manage = auth.grants.has(service.MANAGE)
    if not manage and not product.active:
        raise not_found()
    stmt = select(ShopVariant).where(ShopVariant.product_id == row_id).order_by(ShopVariant.id)
    if not manage:
        stmt = stmt.where(ShopVariant.active)
    return await read_page(auth, stmt, VariantOut, page)


@router.get("/shop-orders")
async def orders(
    auth: Read,
    page: Paging,
    status: str | None = None,
    learner_id: Annotated[str | None, Query(alias="learnerId")] = None,
) -> Page[OrderOut]:
    status = filter_value(status, "status", ("placed", "paid", "ready", "collected", "cancelled"))
    learner_id = filter_value(learner_id, "learnerId")
    stmt = service.scoped_orders(auth).order_by(ShopOrder.created_at.desc(), ShopOrder.id)
    if status is not None:
        stmt = stmt.where(ShopOrder.status == status)
    if learner_id is not None:
        stmt = stmt.where(ShopOrder.learner_id == learner_id)
    return await mapped_page(auth, stmt, page, service.order_out)


@router.get("/shop-orders/{row_id}")
async def order(auth: Read, row_id: str) -> OrderOut:
    return await service.order_out(auth, await service.scoped_order(auth, row_id))


@router.get("/shop-sales")
async def sales(auth: Manage, page: Paging, kind: str | None = None, campus_id: CampusFilter = None) -> Page[SaleOut]:
    kind = filter_value(kind, "kind", ("sale", "return"))
    campus_id = filter_value(campus_id, "campusId")
    stmt = select(ShopSale).order_by(ShopSale.at.desc(), ShopSale.id)
    if kind is not None:
        stmt = stmt.where(ShopSale.kind == kind)
    if campus_id is not None:
        stmt = stmt.where(ShopSale.campus_id == campus_id)
    return await mapped_page(auth, stmt, page, service.sale_out)


@router.get("/restock-suggestions")
async def restock(
    auth: Manage, page: Paging, decision: str | None = None, campus_id: CampusFilter = None
) -> Page[RestockOut]:
    decision = filter_value(decision, "decision", ("pending", "accepted", "edited", "rejected"))
    campus_id = filter_value(campus_id, "campusId")
    stmt = select(RestockSuggestion).order_by(RestockSuggestion.created_at.desc(), RestockSuggestion.id)
    if decision is not None:
        stmt = stmt.where(RestockSuggestion.decision == decision)
    if campus_id is not None:
        stmt = stmt.where(RestockSuggestion.campus_id == campus_id)
    return await read_page(auth, stmt, RestockOut, page)
