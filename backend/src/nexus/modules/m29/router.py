"""M29 curriculum and lesson-planning endpoints (shapes, order and errors as `m29.ts`, NEX-280)."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m15.models import Subject
from nexus.modules.m29 import service
from nexus.modules.m29.models import Outcome, OutcomeFramework, OutcomeMapping, SyllabusUnit
from nexus.modules.m29.schemas import (
    CoverageOut,
    LessonPlanDeliveredIn,
    LessonPlanIn,
    LessonPlanOut,
    LessonPlanReviewIn,
    LessonPlanSubmitIn,
    OutcomeFrameworkOut,
    OutcomeMappingOut,
    OutcomeOut,
    SyllabusUnitOut,
)

router = APIRouter(prefix="/api/v1", tags=["m29 curriculum"])
Reader = Annotated[Authorized, Depends(require("m29.curriculum.read", "M29"), scope="function")]
Writer = Annotated[Authorized, Depends(require(service.WRITE, "M29"), scope="function")]
Reviewer = Annotated[Authorized, Depends(require(service.REVIEW, "M29"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]


def _body(schema: Any) -> dict[str, Any]:
    return {"requestBody": {"required": True, "content": {"application/json": {"schema": schema.model_json_schema()}}}}


@router.get("/outcome-frameworks")
async def frameworks(auth: Reader, page: Paging) -> Page[OutcomeFrameworkOut]:
    statement = select(OutcomeFramework).order_by(OutcomeFramework.id)
    return await service.read_page(auth, statement, OutcomeFrameworkOut, page)


@router.get("/outcomes")
async def outcomes(
    auth: Reader, page: Paging, framework_id: Annotated[str | None, Query(alias="frameworkId")] = None
) -> Page[OutcomeOut]:
    statement = select(Outcome).order_by(Outcome.id)
    if framework_id is not None:
        await service.exists(auth, OutcomeFramework, framework_id)
        statement = statement.where(Outcome.framework_id == framework_id)
    return await service.read_page(auth, statement, OutcomeOut, page)


@router.get("/outcome-mappings")
async def mappings(
    auth: Reader, page: Paging, framework_id: Annotated[str | None, Query(alias="frameworkId")] = None
) -> Page[OutcomeMappingOut]:
    statement = select(OutcomeMapping).order_by(OutcomeMapping.id)
    if framework_id is not None:
        await service.exists(auth, OutcomeFramework, framework_id)
        statement = statement.where(service.mapping_filter(framework_id))
    return await service.read_page(auth, statement, OutcomeMappingOut, page)


@router.get("/syllabus-units")
async def syllabus_units(
    auth: Reader, page: Paging, subject_id: Annotated[str | None, Query(alias="subjectId")] = None
) -> Page[SyllabusUnitOut]:
    statement = select(SyllabusUnit).order_by(SyllabusUnit.id)
    if subject_id is not None:
        await service.exists(auth, Subject, subject_id)
        statement = statement.where(SyllabusUnit.subject_id == subject_id)
    return await service.read_page(auth, statement, SyllabusUnitOut, page)


@router.get("/lesson-plans")
async def lesson_plans(
    auth: Reader, page: Paging, offering_id: Annotated[str | None, Query(alias="subjectOfferingId")] = None
) -> Page[LessonPlanOut]:
    return await service.plan_page(auth, page, offering_id)


@router.get("/syllabus-coverage")
async def syllabus_coverage(
    auth: Reader, offering_id: Annotated[str | None, Query(alias="subjectOfferingId")] = None
) -> CoverageOut:
    return await service.coverage(auth, offering_id)


# Bodies are read after the guard so malformed JSON cannot mask a disabled module or missing permission.
@router.post("/lesson-plans", status_code=201, openapi_extra=_body(LessonPlanIn))
async def create_plan(auth: Writer, request: Request) -> LessonPlanOut:
    return await service.create_plan(auth, await request.body())


@router.put("/lesson-plans/{plan_id}", openapi_extra=_body(LessonPlanIn))
async def update_plan(auth: Writer, plan_id: str, request: Request) -> LessonPlanOut:
    return await service.update_plan(auth, plan_id, await request.body())


@router.post("/lesson-plans/{plan_id}/submit", openapi_extra=_body(LessonPlanSubmitIn))
async def submit_plan(auth: Writer, plan_id: str, request: Request) -> LessonPlanOut:
    return await service.submit_plan(auth, plan_id, await request.body())


@router.post("/lesson-plans/{plan_id}/review", openapi_extra=_body(LessonPlanReviewIn))
async def review_plan(auth: Reviewer, plan_id: str, request: Request) -> LessonPlanOut:
    return await service.review_plan(auth, plan_id, await request.body())


@router.post("/lesson-plans/{plan_id}/delivered", openapi_extra=_body(LessonPlanDeliveredIn))
async def deliver_plan(auth: Writer, plan_id: str, request: Request) -> LessonPlanOut:
    return await service.deliver_plan(auth, plan_id, await request.body())
