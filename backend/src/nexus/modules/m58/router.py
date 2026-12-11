"""Read-only M58 procurement routes."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import forbidden, read_page
from nexus.modules.m58 import service
from nexus.modules.m58.models import ProcurementQuoteComparison, PurchaseRequisition, Vendor, VendorQuote
from nexus.modules.m58.schemas import ProcurementQuoteComparisonOut, PurchaseRequisitionOut, VendorOut, VendorQuoteOut

router = APIRouter(prefix="/api/v1", tags=["m58"])
Entitled = Annotated[Authorized, Depends(require(None, "M58"), scope="function")]


def _reader(auth: Entitled) -> Authorized:
    if not (auth.grants.has(service.READ) or auth.grants.has(service.MANAGE)):
        raise forbidden()
    return auth


Read = Annotated[Authorized, Depends(_reader)]
Manage = Annotated[Authorized, Depends(require(service.MANAGE, "M58"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
RequisitionFilter = Annotated[str | None, Query(alias="requisitionId")]


@router.get("/vendors")
async def vendors(auth: Read, page: Paging) -> Page[VendorOut]:
    return await read_page(auth, select(Vendor).order_by(Vendor.id), VendorOut, page)


@router.get("/purchase-requisitions")
async def requisitions(auth: Read, page: Paging) -> Page[PurchaseRequisitionOut]:
    statement = service.requisitions(auth).order_by(PurchaseRequisition.id)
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
