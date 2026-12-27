"""M50 appraisal and professional development read routes."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import forbidden, not_found, read_page
from nexus.modules.m48.service import exists
from nexus.modules.m50 import service
from nexus.modules.m50.models import (
    AppraisalAiSuggestion,
    AppraisalCycle,
    AppraisalReview,
    PdCourse,
    StaffCertification,
    StaffGoal,
    StaffObservation,
)
from nexus.modules.m50.schemas import (
    AppraisalAiSuggestionOut,
    AppraisalCycleOut,
    AppraisalReviewOut,
    PdCourseOut,
    StaffCertificationOut,
    StaffGoalOut,
    StaffObservationOut,
)
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m50"])
Entitled = Annotated[Authorized, Depends(require(None, "M50"), scope="function")]


def _appraisal_reader(auth: Entitled) -> Authorized:
    if not (auth.grants.has(service.READ) or auth.grants.has(service.MANAGE)):
        raise forbidden()
    return auth


Appraisal = Annotated[Authorized, Depends(_appraisal_reader)]
Manage = Annotated[Authorized, Depends(require(service.MANAGE, "M50"), scope="function")]
PdRead = Annotated[Authorized, Depends(require(service.PD, "M50"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]
EmploymentFilter = Annotated[str | None, Query(alias="staffEmploymentId")]
CycleFilter = Annotated[str | None, Query(alias="appraisalCycleId")]
ProfileFilter = Annotated[str | None, Query(alias="staffProfileId")]
ObservationFilter = Annotated[str | None, Query(alias="observationId")]
ReviewFilter = Annotated[str | None, Query(alias="appraisalReviewId")]


@router.get("/appraisal-cycles")
async def cycles(auth: Appraisal, page: Paging) -> Page[AppraisalCycleOut]:
    return await read_page(
        auth,
        select(AppraisalCycle).order_by(AppraisalCycle.starts_on.desc(), AppraisalCycle.id),
        AppraisalCycleOut,
        page,
    )


@router.get("/staff-goals")
async def goals(auth: Appraisal, page: Paging, employment: EmploymentFilter = None) -> Page[StaffGoalOut]:
    scope = await service.staff_scope(
        auth, StaffGoal.staff_employment_id, (employment or "").strip() or None, employment=True
    )
    newest = select(StaffGoal).where(scope).order_by(StaffGoal.due_on.desc().nulls_first(), StaffGoal.id)
    return await read_page(auth, newest, StaffGoalOut, page)


@router.get("/staff-observations")
async def observations(
    auth: Appraisal, page: Paging, cipher: Cipher, staff: ProfileFilter = None
) -> Page[StaffObservationOut]:
    """`staffProfileId` narrows the list to the visits to one person's lessons, never beyond what the viewer may see."""
    scope = await service.observation_scope(auth)
    statement = select(StaffObservation).where(scope)
    if staff is not None and staff.strip():
        statement = statement.where(StaffObservation.observed_staff_profile_id == staff.strip())
    statement = statement.order_by(StaffObservation.observed_at.desc(), StaffObservation.id)
    return await service.sealed_page(auth, statement, page, cipher, service.observation_out)


@router.get("/staff-observations/{observation_id}")
async def observation(auth: Appraisal, observation_id: str, cipher: Cipher) -> StaffObservationOut:
    scope = await service.observation_scope(auth)
    row = await auth.ctx.db.scalar(select(StaffObservation).where(StaffObservation.id == observation_id, scope))
    if row is None:
        raise not_found()
    return await service.observation_out(row, cipher)


@router.get("/appraisal-reviews")
async def reviews(
    auth: Appraisal, page: Paging, cipher: Cipher, employment: EmploymentFilter = None, cycle: CycleFilter = None
) -> Page[AppraisalReviewOut]:
    cycle = (cycle or "").strip() or None
    await exists(auth, AppraisalCycle, cycle)
    scope = await service.staff_scope(
        auth, AppraisalReview.staff_employment_id, (employment or "").strip() or None, employment=True
    )
    statement = select(AppraisalReview).where(scope).order_by(AppraisalReview.created_at.desc(), AppraisalReview.id)
    if cycle is not None:
        statement = statement.where(AppraisalReview.appraisal_cycle_id == cycle)
    return await service.sealed_page(auth, statement, page, cipher, service.review_out)


@router.get("/appraisal-reviews/{review_id}")
async def review(auth: Appraisal, review_id: str, cipher: Cipher) -> AppraisalReviewOut:
    scope = await service.staff_scope(auth, AppraisalReview.staff_employment_id, None, employment=True)
    row = await auth.ctx.db.scalar(select(AppraisalReview).where(AppraisalReview.id == review_id, scope))
    if row is None:
        raise not_found()
    return await service.review_out(row, cipher)


@router.get("/pd-courses")
async def courses(auth: PdRead, page: Paging) -> Page[PdCourseOut]:
    return await read_page(
        auth, select(PdCourse).order_by(PdCourse.starts_on.desc().nulls_last(), PdCourse.id), PdCourseOut, page
    )


@router.get("/staff-certifications")
async def certifications(auth: Appraisal, page: Paging, staff: ProfileFilter = None) -> Page[StaffCertificationOut]:
    scope = await service.staff_scope(auth, StaffCertification.staff_profile_id, (staff or "").strip() or None)
    statement = (
        select(StaffCertification).where(scope).order_by(StaffCertification.issued_on.desc(), StaffCertification.id)
    )
    return await read_page(auth, statement, StaffCertificationOut, page)


@router.get("/appraisal-ai-suggestions")
async def suggestions(
    auth: Manage, page: Paging, cipher: Cipher, observed: ObservationFilter = None, review_id: ReviewFilter = None
) -> Page[AppraisalAiSuggestionOut]:
    observed = (observed or "").strip() or None
    review_id = (review_id or "").strip() or None
    await exists(auth, StaffObservation, observed)
    await exists(auth, AppraisalReview, review_id)
    statement = select(AppraisalAiSuggestion).order_by(AppraisalAiSuggestion.id)
    if observed is not None:
        statement = statement.where(AppraisalAiSuggestion.observation_id == observed)
    if review_id is not None:
        statement = statement.where(AppraisalAiSuggestion.appraisal_review_id == review_id)
    return await service.sealed_page(auth, statement, page, cipher, service.suggestion_out)
