"""M68 scoped reads."""

from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import ColumnElement, func, or_, select

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.core.search import WantedIds
from nexus.modules.m53.service import filter_value
from nexus.modules.m54.service import mapped_page
from nexus.modules.m68 import service
from nexus.modules.m68.models import EmployerReview, Internship, LogbookEntry, LogbookSummary
from nexus.modules.m68.schemas import (
    EmployerReviewOut,
    InternshipHoursOut,
    InternshipOut,
    LogbookEntryOut,
    LogbookSummaryOut,
)

router = APIRouter(prefix="/api/v1", tags=["m68"])
Read = Annotated[Authorized, Depends(require(service.READ, "M68"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]


def checked_filter(value: str | None, key: str, allowed: tuple[str, ...] | None = None) -> str | None:
    try:
        return filter_value(value, key, allowed)
    except ApiError:
        raise ApiError(
            400,
            "invalid_request",
            "The request is not valid.",
            [ApiErrorDetail(path=key, message="Invalid filter value")],
        ) from None


@router.get("/internships")
async def internships(
    auth: Read, request: Request, page: Paging, ids: WantedIds, status: str | None = None, kind: str | None = None
) -> Page[InternshipOut]:
    status = checked_filter(status, "status", ("planned", "active", "completed", "terminated"))
    kind = checked_filter(kind, "kind", ("internship", "apprenticeship", "industrial_training"))
    stmt = select(Internship).order_by(Internship.starts_on.desc(), Internship.id)
    if ids is not None:
        stmt = stmt.where(Internship.id.in_(ids))
    if status is not None:
        stmt = stmt.where(Internship.status == status)
    if kind is not None:
        stmt = stmt.where(Internship.kind == kind)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(or_(Internship.id.in_(service.own(auth)), Internship.id.in_(await service.mentored(auth))))

    async def mapper(auth: Authorized, row: Internship) -> InternshipOut:
        return await service.internship_out(row, request.app.state.field_cipher)

    return await mapped_page(auth, stmt, page, mapper)


@router.get("/internships/{row_id}/hours")
async def hours(auth: Read, row_id: str) -> InternshipHoursOut:
    row = await service.scoped(auth, row_id)

    def total(status: str) -> ColumnElement[Decimal]:
        return func.coalesce(func.sum(LogbookEntry.hours).filter(LogbookEntry.status == status), 0)

    sums = await auth.ctx.db.execute(
        select(total("approved"), total("submitted")).where(LogbookEntry.internship_id == row.id)
    )
    approved, submitted = sums.one()
    return InternshipHoursOut.model_validate(
        {
            "internship_id": row.id,
            "required_hours": row.required_hours,
            "approved_hours": float(approved),
            "submitted_hours": float(submitted),
        }
    )


@router.get("/logbook-entries")
async def entries(
    auth: Read,
    request: Request,
    page: Paging,
    internship_id: Annotated[str | None, Query(alias="internshipId")] = None,
    status: str | None = None,
) -> Page[LogbookEntryOut]:
    internship_id = checked_filter(internship_id, "internshipId")
    status = checked_filter(status, "status", ("draft", "submitted", "approved", "returned"))
    stmt = select(LogbookEntry).order_by(LogbookEntry.week_starting.desc(), LogbookEntry.id)
    if internship_id is not None:
        await service.scoped(auth, internship_id)
        stmt = stmt.where(LogbookEntry.internship_id == internship_id)
    if status is not None:
        stmt = stmt.where(LogbookEntry.status == status)
    visible = LogbookEntry.status != "draft"
    if not auth.grants.has(service.MANAGE):
        visible = visible & LogbookEntry.internship_id.in_(await service.mentored(auth))
    stmt = stmt.where(or_(LogbookEntry.internship_id.in_(service.own(auth)), visible))

    async def mapper(auth: Authorized, row: LogbookEntry) -> LogbookEntryOut:
        return await service.entry_out(row, request.app.state.field_cipher)

    return await mapped_page(auth, stmt, page, mapper)


@router.get("/employer-reviews")
async def reviews(
    auth: Read,
    request: Request,
    page: Paging,
    internship_id: Annotated[str | None, Query(alias="internshipId")] = None,
) -> Page[EmployerReviewOut]:
    internship_id = checked_filter(internship_id, "internshipId")
    stmt = select(EmployerReview).order_by(EmployerReview.stage.desc(), EmployerReview.id)
    if internship_id is not None:
        await service.scoped(auth, internship_id)
        stmt = stmt.where(EmployerReview.internship_id == internship_id)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(
            or_(
                EmployerReview.internship_id.in_(service.own(auth)),
                EmployerReview.internship_id.in_(await service.mentored(auth)),
            )
        )

    async def mapper(auth: Authorized, row: EmployerReview) -> EmployerReviewOut:
        return await service.review_out(row, request.app.state.field_cipher)

    return await mapped_page(auth, stmt, page, mapper)


@router.get("/logbook-summaries")
async def summaries(
    auth: Read,
    request: Request,
    page: Paging,
    internship_id: Annotated[str | None, Query(alias="internshipId")] = None,
    decision: str | None = None,
) -> Page[LogbookSummaryOut]:
    internship_id = checked_filter(internship_id, "internshipId")
    decision = checked_filter(decision, "decision", ("pending", "accepted", "edited", "rejected"))
    stmt = select(LogbookSummary).order_by(LogbookSummary.created_at.desc(), LogbookSummary.id)
    if internship_id is not None:
        await service.scoped(auth, internship_id)
        stmt = stmt.where(LogbookSummary.internship_id == internship_id)
    if decision is not None:
        stmt = stmt.where(LogbookSummary.decision == decision)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(LogbookSummary.internship_id.in_(await service.mentored(auth)))

    async def mapper(auth: Authorized, row: LogbookSummary) -> LogbookSummaryOut:
        return await service.summary_out(row, request.app.state.field_cipher)

    return await mapped_page(auth, stmt, page, mapper)
