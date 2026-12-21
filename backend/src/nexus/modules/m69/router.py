"""M69 tenant-wide read routes."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import read_page
from nexus.modules.m53.service import filter_value as base_filter_value
from nexus.modules.m54.service import mapped_page
from nexus.modules.m61.service import audit
from nexus.modules.m69 import service
from nexus.modules.m69.models import Agreement, Checklist, Enrolment, Profile, Transfer, Visa
from nexus.modules.m69.schemas import AgreementOut, ChecklistOut, EnrolmentOut, ProfileOut, TransferOut, VisaOut

router = APIRouter(prefix="/api/v1", tags=["m69"])
Read = Annotated[Authorized, Depends(require(service.READ, "M69"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]


def filter_value(value: str | None, key: str, allowed: tuple[str, ...] | None = None) -> str | None:
    try:
        return base_filter_value(value, key, allowed)
    except ApiError:
        raise ApiError(
            400,
            "invalid_request",
            "The request is not valid.",
            [ApiErrorDetail(path=key, message="Invalid filter value")],
        ) from None


@router.get("/international-profiles/{row_id}")
async def profile(auth: Read, row_id: str) -> ProfileOut:
    row = await service.row_of(auth, Profile, row_id)
    await audit(auth, service.READ, "internationalProfile", row.id)
    return ProfileOut.model_validate(row, from_attributes=True)


@router.get("/international-profiles")
async def international_profiles(auth: Read, page: Paging, sponsor: str | None = None) -> Page[ProfileOut]:
    sponsor = filter_value(sponsor, "sponsor", ("self", "family", "scholarship", "employer", "government"))
    stmt = select(Profile).order_by(Profile.learner_id.collate("und-x-icu"), Profile.id)
    if sponsor is not None:
        stmt = stmt.where(Profile.sponsor == sponsor)
    result = await read_page(auth, stmt, ProfileOut, page)
    await audit(auth, service.READ, "internationalProfile", None)
    return result


@router.get("/visa-records")
async def visa_records(
    auth: Read,
    page: Paging,
    request: Request,
    learner_id: Annotated[str | None, Query(alias="learnerId")] = None,
    status: str | None = None,
) -> Page[VisaOut]:
    learner_id = filter_value(learner_id, "learnerId")
    status = filter_value(status, "status", ("planned", "applied", "granted", "refused", "expired"))
    if learner_id is not None:
        await service.row_of(auth, Learner, learner_id)
    stmt = select(Visa).order_by(Visa.expires_on.asc().nulls_last(), Visa.id)
    if learner_id is not None:
        stmt = stmt.where(Visa.learner_id == learner_id)
    if status is not None:
        stmt = stmt.where(Visa.status == status)

    async def mapper(auth: Authorized, row: Visa) -> VisaOut:
        return await service.visa_out(row, request.app.state.field_cipher)

    result = await mapped_page(auth, stmt, page, mapper)
    await audit(auth, service.READ, "visaRecord", None)
    return result


@router.get("/exchange-agreements")
async def exchange_agreements(
    auth: Read,
    page: Paging,
    status: str | None = None,
    direction: str | None = None,
) -> Page[AgreementOut]:
    status = filter_value(status, "status", ("draft", "active", "expired"))
    direction = filter_value(direction, "direction", ("inbound", "outbound", "both"))
    stmt = select(Agreement).order_by(Agreement.starts_on.desc(), Agreement.id)
    if status is not None:
        stmt = stmt.where(Agreement.status == status)
    if direction is not None:
        stmt = stmt.where(Agreement.direction == direction)
    result = await read_page(auth, stmt, AgreementOut, page)
    return result


@router.get("/exchange-enrolments")
async def exchange_enrolments(
    auth: Read,
    page: Paging,
    agreement_id: Annotated[str | None, Query(alias="agreementId")] = None,
    status: str | None = None,
) -> Page[EnrolmentOut]:
    agreement_id = filter_value(agreement_id, "agreementId")
    status = filter_value(status, "status", ("nominated", "accepted", "in_progress", "completed", "withdrawn"))
    if agreement_id is not None:
        await service.row_of(auth, Agreement, agreement_id)
    stmt = select(Enrolment).order_by(Enrolment.created_at.desc(), Enrolment.id)
    if agreement_id is not None:
        stmt = stmt.where(Enrolment.agreement_id == agreement_id)
    if status is not None:
        stmt = stmt.where(Enrolment.status == status)
    result = await read_page(auth, stmt, EnrolmentOut, page)
    return result


@router.get("/credit-transfers")
async def credit_transfers(auth: Read, page: Paging, request: Request, status: str | None = None) -> Page[TransferOut]:
    status = filter_value(status, "status", ("requested", "approved", "rejected"))
    stmt = select(Transfer).order_by(Transfer.created_at.desc(), Transfer.id)
    if status is not None:
        stmt = stmt.where(Transfer.status == status)

    async def mapper(auth: Authorized, row: Transfer) -> TransferOut:
        return await service.transfer_out(row, request.app.state.field_cipher)

    result = await mapped_page(auth, stmt, page, mapper)
    await audit(auth, service.READ, "creditTransfer", None)
    return result


@router.get("/mobility-checklists")
async def mobility_checklists(
    auth: Read, request: Request, page: Paging, decision: str | None = None
) -> Page[ChecklistOut]:
    decision = filter_value(decision, "decision", ("pending", "accepted", "dismissed"))
    stmt = select(Checklist).order_by(Checklist.created_at.desc(), Checklist.id)
    if decision is not None:
        stmt = stmt.where(Checklist.decision == decision)

    async def mapper(auth: Authorized, row: Checklist) -> ChecklistOut:
        return await service.checklist_out(row, request.app.state.field_cipher)

    return await mapped_page(auth, stmt, page, mapper)
