"""Guarded staff admissions endpoints (M12)."""

from typing import Annotated, get_args

from fastapi import APIRouter, Body, Depends, Request
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.exc import StatementError

from nexus.core.bodies import parse_body
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m01.models import Institution
from nexus.modules.m12 import placements, writes
from nexus.modules.m12.models import AdmissionOffer, Enquiry, EnquiryForm, WaitlistEntry
from nexus.modules.m12.places import applications_at, enquiries_at
from nexus.modules.m12.schemas import (
    AdmissionOfferOut,
    ApplicationOut,
    ApplyIn,
    DecisionIn,
    EnquiryFormSummaryOut,
    EnquiryIn,
    EnquiryOut,
    EnquiryStatus,
    PlacementIn,
    WaitlistEntryOut,
)
from nexus.modules.m12.service import READ, application_page, create_enquiry
from nexus.modules.m15.service import read_page
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m12 admissions"])
Reader = Annotated[Authorized, Depends(require(READ, "M12"), scope="function")]
Manager = Annotated[Authorized, Depends(require("m12.admissions.manage", "M12"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]


Officer = Annotated[Authorized, Depends(require("m12.admissions.manage", "M12", people_only=True), scope="function")]
Raw = Annotated[object, Body()]


@router.post("/applications", status_code=201)
async def apply(auth: Officer, body: Raw) -> dict[str, str]:
    return {"id": await writes.apply(auth, parse_body(ApplyIn, body))}


@router.post("/applications/{application_id}/decision")
async def decide(auth: Officer, application_id: str, body: Raw) -> dict[str, str]:
    return {"id": await writes.decide(auth, application_id, parse_body(DecisionIn, body))}


@router.post("/applications/{application_id}/placement")
async def placement(auth: Officer, application_id: str, body: Raw) -> dict[str, str]:
    return {"id": await placements.place(auth, application_id, parse_body(PlacementIn, body))}


@router.get("/enquiries")
async def enquiries(auth: Reader, page: Paging, status: str | None = None) -> Page[EnquiryOut]:
    here = Enquiry.id.in_(enquiries_at(auth, READ))
    query = select(Enquiry).where(here).order_by(Enquiry.list_order, Enquiry.id)
    status = (status or "").strip()
    if status:
        if status not in get_args(EnquiryStatus):
            return Page.of([], 0, page)
        query = query.where(Enquiry.status == status)
    return await read_page(auth.ctx.db, query, EnquiryOut, page)


@router.get("/applications")
async def applications(auth: Reader, page: Paging, cipher: Cipher) -> Page[ApplicationOut]:
    return await application_page(auth, page, cipher)


@router.get("/admission-offers")
async def admission_offers(auth: Reader, page: Paging) -> Page[AdmissionOfferOut]:
    here = AdmissionOffer.application_id.in_(applications_at(auth, READ))
    query = select(AdmissionOffer).where(here).order_by(AdmissionOffer.list_order, AdmissionOffer.id)
    return await read_page(auth.ctx.db, query, AdmissionOfferOut, page)


@router.get("/waitlist")
async def waitlist(auth: Reader, page: Paging) -> Page[WaitlistEntryOut]:
    here = WaitlistEntry.application_id.in_(applications_at(auth, READ))
    query = select(WaitlistEntry).where(here).order_by(WaitlistEntry.list_order, WaitlistEntry.id)
    return await read_page(auth.ctx.db, query, WaitlistEntryOut, page)


@router.get("/enquiry-forms")
async def enquiry_forms(auth: Manager, page: Paging) -> Page[EnquiryFormSummaryOut]:
    """The signed-in tenant's public form ids (D79), one per institution."""
    db = auth.ctx.db
    total = await db.scalar(select(func.count()).select_from(EnquiryForm))
    rows = await db.execute(
        select(EnquiryForm.id, EnquiryForm.tenant_id, EnquiryForm.institution_id, Institution.name)
        .join(
            Institution,
            (Institution.id == EnquiryForm.institution_id) & (Institution.tenant_id == EnquiryForm.tenant_id),
        )
        .order_by(EnquiryForm.institution_id, EnquiryForm.id)
        .limit(page.page_size)
        .offset(page.offset)
    )
    items = [
        EnquiryFormSummaryOut(
            id=row.id, tenant_id=row.tenant_id, institution_id=row.institution_id, institution_name=row.name
        )
        for row in rows
    ]
    return Page.of(items, total or 0, page)


@router.post(
    "/enquiries",
    status_code=201,
    openapi_extra={
        "requestBody": {"required": True, "content": {"application/json": {"schema": EnquiryIn.model_json_schema()}}}
    },
)
async def post_enquiry(auth: Manager, request: Request) -> EnquiryOut:
    # Parse after both guards and never reflect extra keys or input values in validation details.
    try:
        data = EnquiryIn.model_validate_json(await request.body())
    except ValidationError as exc:
        details = [
            ApiErrorDetail(
                path="" if issue["type"] == "extra_forbidden" else ".".join(map(str, issue["loc"])),
                message="Invalid JSON body" if issue["type"] == "json_invalid" else "Invalid enquiry field",
            )
            for issue in exc.errors(include_input=False)
        ]
        raise ApiError(400, "invalid_request", "The request is not valid.", details) from None
    try:
        return await create_enquiry(auth, data)
    except (StatementError, ValidationError):
        # A failed insert can carry the entire enquiry in its bound parameters or row detail.
        raise ApiError(500, "internal", "Could not create the enquiry.") from None
