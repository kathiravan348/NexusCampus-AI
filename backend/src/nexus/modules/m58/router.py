"""Read-only M58 procurement routes."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from nexus.core.ordering import ranked
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import forbidden, read_page
from nexus.modules.m58 import service
from nexus.modules.m58.models import (
    GoodsReceipt,
    ProcurementQuoteComparison,
    PurchaseOrder,
    PurchaseRequisition,
    PurchaseThreeWayMatch,
    Vendor,
    VendorInvoice,
    VendorQuote,
)
from nexus.modules.m58.schemas import (
    GoodsReceiptOut,
    ProcurementQuoteComparisonOut,
    PurchaseOrderOut,
    PurchaseRequisitionOut,
    PurchaseThreeWayMatchOut,
    VendorInvoiceOut,
    VendorOut,
    VendorQuoteOut,
)

router = APIRouter(prefix="/api/v1", tags=["m58"])
Entitled = Annotated[Authorized, Depends(require(None, "M58"), scope="function")]


def _reader(auth: Entitled) -> Authorized:
    if not (auth.grants.has(service.READ) or auth.grants.has(service.MANAGE)):
        raise forbidden()
    return auth


def _invoice_reader(auth: Entitled) -> Authorized:
    if not (auth.grants.has(service.MANAGE) or auth.grants.has(service.INVOICE_MATCH)):
        raise forbidden()
    return auth


Read = Annotated[Authorized, Depends(_reader)]
Manage = Annotated[Authorized, Depends(require(service.MANAGE, "M58"), scope="function")]
InvoiceRead = Annotated[Authorized, Depends(_invoice_reader)]
Paging = Annotated[PageQuery, Depends(page_query)]
RequisitionFilter = Annotated[str | None, Query(alias="requisitionId")]
OrderFilter = Annotated[str | None, Query(alias="purchaseOrderId")]


@router.get("/vendors")
async def vendors(auth: Read, page: Paging) -> Page[VendorOut]:
    return await read_page(auth, select(Vendor).order_by(Vendor.name, Vendor.id), VendorOut, page)


@router.get("/purchase-requisitions")
async def requisitions(auth: Read, page: Paging) -> Page[PurchaseRequisitionOut]:
    """Those that wait for a decision first, then drafts, then the newest."""
    model = PurchaseRequisition
    order = ranked(model.status, ("submitted",), ("draft",))
    statement = service.requisitions(auth).order_by(order, model.submitted_at.desc().nulls_last(), model.id)
    return await read_page(auth, statement, PurchaseRequisitionOut, page)


@router.get("/purchase-requisitions/{requisition_id}")
async def requisition(auth: Read, requisition_id: str) -> PurchaseRequisitionOut:
    return PurchaseRequisitionOut.model_validate(await service.requisition(auth, requisition_id), from_attributes=True)


@router.get("/vendor-quotes")
async def quotes(auth: Manage, page: Paging, requisition_id: RequisitionFilter = None) -> Page[VendorQuoteOut]:
    statement = select(VendorQuote).order_by(VendorQuote.id)
    if matched := await service.requisition_filter(auth, requisition_id):
        statement = statement.where(VendorQuote.requisition_id == matched)
    return await read_page(auth, statement, VendorQuoteOut, page)


@router.get("/procurement-quote-comparisons")
async def comparisons(
    auth: Manage, page: Paging, requisition_id: RequisitionFilter = None
) -> Page[ProcurementQuoteComparisonOut]:
    statement = select(ProcurementQuoteComparison).order_by(ProcurementQuoteComparison.id)
    if matched := await service.requisition_filter(auth, requisition_id):
        statement = statement.where(ProcurementQuoteComparison.requisition_id == matched)
    return await read_page(auth, statement, ProcurementQuoteComparisonOut, page)


@router.get("/purchase-orders")
async def orders(auth: Manage, page: Paging) -> Page[PurchaseOrderOut]:
    """Those with goods still to come first, then the newest."""
    model = PurchaseOrder
    order = ranked(model.status, ("draft", "issued", "partially_received"))
    statement = select(model).order_by(order, model.issued_at.desc().nulls_last(), model.id)
    return await read_page(auth, statement, PurchaseOrderOut, page)


@router.get("/purchase-orders/{order_id}")
async def order(auth: Manage, order_id: str) -> PurchaseOrderOut:
    return PurchaseOrderOut.model_validate(await service.purchase_order(auth, order_id), from_attributes=True)


@router.get("/goods-receipts")
async def receipts(auth: Manage, page: Paging, order_id: OrderFilter = None) -> Page[GoodsReceiptOut]:
    statement = select(GoodsReceipt).order_by(GoodsReceipt.received_at.desc(), GoodsReceipt.id)
    if matched := await service.order_filter(auth, order_id):
        statement = statement.where(GoodsReceipt.purchase_order_id == matched)
    return await read_page(auth, statement, GoodsReceiptOut, page)


@router.get("/vendor-invoices")
async def invoices(auth: InvoiceRead, page: Paging, order_id: OrderFilter = None) -> Page[VendorInvoiceOut]:
    """Those that need a check first, then those to pay, then the newest."""
    model = VendorInvoice
    order = ranked(model.status, ("received", "matched", "mismatch"), ("approved",))
    statement = select(model).order_by(order, model.due_date.desc(), model.id)
    if matched := await service.order_filter(auth, order_id):
        statement = statement.where(VendorInvoice.purchase_order_id == matched)
    return await read_page(auth, statement, VendorInvoiceOut, page)


@router.get("/purchase-three-way-matches")
async def matches(auth: InvoiceRead, page: Paging, order_id: OrderFilter = None) -> Page[PurchaseThreeWayMatchOut]:
    statement = select(PurchaseThreeWayMatch).order_by(
        PurchaseThreeWayMatch.computed_at.desc(), PurchaseThreeWayMatch.vendor_invoice_id
    )
    if matched := await service.order_filter(auth, order_id):
        statement = statement.where(PurchaseThreeWayMatch.purchase_order_id == matched)
    return await read_page(auth, statement, PurchaseThreeWayMatchOut, page)
