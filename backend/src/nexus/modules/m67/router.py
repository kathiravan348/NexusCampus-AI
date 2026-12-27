"""M67 placement reads."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import or_, select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.core.search import WantedIds
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import read_page
from nexus.modules.m53.service import filter_value
from nexus.modules.m54.service import mapped_page
from nexus.modules.m61.service import audit
from nexus.modules.m67 import service
from nexus.modules.m67.models import Application, Drive, Guidance, JobMatch, Offer, Recruiter, ResumeReview
from nexus.modules.m67.schemas import (
    ApplicationOut,
    DriveOut,
    GuidanceOut,
    JobMatchOut,
    OfferOut,
    RecruiterOut,
    ResumeReviewOut,
)

router = APIRouter(prefix="/api/v1", tags=["m67"])
Read = Annotated[Authorized, Depends(require(service.READ, "M67"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]


@router.get("/recruiters")
async def recruiters(auth: Read, page: Paging, status: str | None = None) -> Page[RecruiterOut]:
    status = filter_value(status, "status", ("active", "blocked"))
    stmt = select(Recruiter).order_by(Recruiter.name.collate("und-x-icu"), Recruiter.id)
    if status is not None:
        stmt = stmt.where(Recruiter.status == status)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(Recruiter.status == "active")
    return await read_page(auth, stmt, RecruiterOut, page)


@router.get("/placement-drives")
async def placement_drives(
    auth: Read,
    page: Paging,
    status: str | None = None,
    recruiter_id: Annotated[str | None, Query(alias="recruiterId")] = None,
) -> Page[DriveOut]:
    status = filter_value(status, "status", ("draft", "open", "closed", "completed"))
    recruiter_id = filter_value(recruiter_id, "recruiterId")
    if recruiter_id is not None:
        await service.row_of(auth, Recruiter, recruiter_id)
    stmt = select(Drive).order_by(Drive.opens_at.desc(), Drive.id)
    if status is not None:
        stmt = stmt.where(Drive.status == status)
    if recruiter_id is not None:
        stmt = stmt.where(Drive.recruiter_id == recruiter_id)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(Drive.status != "draft")
    return await mapped_page(auth, stmt, page, service.drive_out)


@router.get("/placement-applications")
async def placement_applications(
    auth: Read,
    page: Paging,
    ids: WantedIds,
    status: str | None = None,
    drive_id: Annotated[str | None, Query(alias="driveId")] = None,
) -> Page[ApplicationOut]:
    status = filter_value(
        status, "status", ("applied", "shortlisted", "in_rounds", "selected", "not_selected", "withdrawn")
    )
    drive_id = filter_value(drive_id, "driveId")
    if drive_id is not None:
        await service.row_of(auth, Drive, drive_id)
    stmt = select(Application).order_by(Application.updated_at.desc(), Application.id)
    if ids is not None:
        stmt = stmt.where(Application.id.in_(ids))
    if status is not None:
        stmt = stmt.where(Application.status == status)
    if drive_id is not None:
        stmt = stmt.where(Application.drive_id == drive_id)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(Application.learner_id.in_(service.own_learners(auth)))
    return await read_page(auth, stmt, ApplicationOut, page)


@router.get("/placement-offers")
async def placement_offers(
    auth: Read,
    page: Paging,
    status: str | None = None,
    application_id: Annotated[str | None, Query(alias="applicationId")] = None,
) -> Page[OfferOut]:
    status = filter_value(status, "status", ("offered", "accepted", "declined", "revoked"))
    application_id = filter_value(application_id, "applicationId")
    if application_id is not None:
        await service.row_of(auth, Application, application_id)
    stmt = select(Offer).order_by(Offer.created_at.desc(), Offer.id)
    if status is not None:
        stmt = stmt.where(Offer.status == status)
    if application_id is not None:
        stmt = stmt.where(Offer.application_id == application_id)
    if not auth.grants.has(service.MANAGE):
        own = select(Application.id).where(Application.learner_id.in_(service.own_learners(auth)))
        stmt = stmt.where(Offer.application_id.in_(own))
    return await read_page(auth, stmt, OfferOut, page)


@router.get("/guidance-sessions")
async def guidance_sessions(
    auth: Read, page: Paging, request: Request, learner_id: Annotated[str | None, Query(alias="learnerId")] = None
) -> Page[GuidanceOut]:
    learner_id = filter_value(learner_id, "learnerId")
    if learner_id is not None:
        await service.row_of(auth, Learner, learner_id)
    stmt = select(Guidance).order_by(Guidance.at.desc(), Guidance.id)
    if learner_id is not None:
        stmt = stmt.where(Guidance.learner_id == learner_id)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(
            or_(
                Guidance.learner_id.in_(service.own_learners(auth)),
                Guidance.counsellor_staff_profile_id == await service.staff_actor(auth),
            )
        )

    async def mapper(auth: Authorized, row: Guidance) -> GuidanceOut:
        return await service.guidance_out(auth, row, request.app.state.field_cipher)

    result = await mapped_page(auth, stmt, page, mapper)
    await audit(auth, service.READ, "guidanceSession", None)
    return result


@router.get("/resume-reviews")
async def resume_reviews(
    auth: Read,
    request: Request,
    page: Paging,
    application_id: Annotated[str | None, Query(alias="applicationId")] = None,
) -> Page[ResumeReviewOut]:
    application_id = filter_value(application_id, "applicationId")
    if application_id is not None:
        await service.row_of(auth, Application, application_id)
    stmt = select(ResumeReview).order_by(ResumeReview.created_at.desc(), ResumeReview.id)
    if application_id is not None:
        stmt = stmt.where(ResumeReview.application_id == application_id)
    stmt = stmt.where(ResumeReview.learner_id.in_(service.own_learners(auth)))

    async def mapper(auth: Authorized, row: ResumeReview) -> ResumeReviewOut:
        return await service.resume_out(row, request.app.state.field_cipher)

    return await mapped_page(auth, stmt, page, mapper)


@router.get("/job-matches")
async def job_matches(
    auth: Read,
    request: Request,
    page: Paging,
    decision: str | None = None,
    drive_id: Annotated[str | None, Query(alias="driveId")] = None,
) -> Page[JobMatchOut]:
    decision = filter_value(decision, "decision", ("pending", "shown", "dismissed"))
    drive_id = filter_value(drive_id, "driveId")
    if drive_id is not None:
        await service.row_of(auth, Drive, drive_id)
    stmt = select(JobMatch).order_by(JobMatch.created_at.desc(), JobMatch.id)
    if decision is not None:
        stmt = stmt.where(JobMatch.decision == decision)
    if drive_id is not None:
        stmt = stmt.where(JobMatch.drive_id == drive_id)
    if not auth.grants.has(service.DECIDE):
        stmt = stmt.where(JobMatch.learner_id.in_(service.own_learners(auth)), JobMatch.decision == "shown")

    async def mapper(auth: Authorized, row: JobMatch) -> JobMatchOut:
        return await service.match_out(row, request.app.state.field_cipher)

    return await mapped_page(auth, stmt, page, mapper)
