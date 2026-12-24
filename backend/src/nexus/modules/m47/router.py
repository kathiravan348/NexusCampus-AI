"""M47 staff-record endpoints (shapes, order and errors as `m47.ts` / `m47-staff-writes.ts`, NEX-439)."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m01.places import in_places
from nexus.modules.m47 import records, service
from nexus.modules.m47.models import Position
from nexus.modules.m47.schemas import (
    EmploymentStatusIn,
    OnboardingTaskOut,
    PositionIn,
    PositionOut,
    PositionStatusIn,
    StaffEmploymentOut,
    StaffMemberOut,
    StaffRecordIn,
    StaffRecordUpdateIn,
)

router = APIRouter(prefix="/api/v1", tags=["m47 staff records"])
Reader = Annotated[Authorized, Depends(require(service.READ, "M47"), scope="function")]
Manager = Annotated[Authorized, Depends(require(service.MANAGE, "M47"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
KEY = "Idempotency-Key"


def _body(schema: Any) -> dict[str, Any]:
    return {"requestBody": {"required": True, "content": {"application/json": {"schema": schema.model_json_schema()}}}}


@router.get("/positions")
async def positions(auth: Reader, page: Paging) -> Page[PositionOut]:
    visible = in_places(auth, service.READ, Position.institution_id, Position.campus_id)
    return await service.read_page(auth, select(Position).where(visible).order_by(Position.id), PositionOut, page)


@router.get("/staff-employments")
async def employments(auth: Reader, page: Paging) -> Page[StaffEmploymentOut]:
    statement = service.visible_employments(auth)
    return await service.read_page(auth, statement, StaffEmploymentOut, page)


@router.get("/staff-employments/{employment_id}")
async def employment(auth: Reader, employment_id: str) -> StaffEmploymentOut:
    return await service.employment(auth, employment_id)


@router.get("/onboarding-tasks")
async def onboarding_tasks(
    auth: Reader, page: Paging, employment_id: Annotated[str | None, Query(alias="staffEmploymentId")] = None
) -> Page[OnboardingTaskOut]:
    return await service.task_page(auth, page, employment_id)


# Bodies are read after the guard so malformed JSON cannot mask a disabled module or missing permission.
@router.post("/onboarding-tasks/{task_id}/done")
async def complete_task(auth: Manager, task_id: str, request: Request) -> OnboardingTaskOut:
    return await service.complete_task(auth, task_id, request.headers.get(KEY))


@router.post("/positions/{position_id}/status", openapi_extra=_body(PositionStatusIn))
async def position_status(auth: Manager, position_id: str, request: Request) -> PositionOut:
    return await service.set_position_status(auth, position_id, request.headers.get(KEY), await request.body())


@router.post("/staff-employments/{employment_id}/status", openapi_extra=_body(EmploymentStatusIn))
async def employment_status(auth: Manager, employment_id: str, request: Request) -> StaffEmploymentOut:
    return await service.set_employment_status(auth, employment_id, request.headers.get(KEY), await request.body())


@router.get("/staff-members")
async def staff_members(auth: Reader, page: Paging) -> Page[StaffMemberOut]:
    return await records.member_page(auth, page)


@router.post("/positions", status_code=201, openapi_extra=_body(PositionIn))
async def create_position(auth: Manager, request: Request) -> PositionOut:
    return await records.create_position(auth, request.headers.get(KEY), await request.body())


@router.put("/positions/{position_id}", openapi_extra=_body(PositionIn))
async def update_position(auth: Manager, position_id: str, request: Request) -> PositionOut:
    return await records.update_position(auth, position_id, request.headers.get(KEY), await request.body())


@router.post("/staff-employments", status_code=201, openapi_extra=_body(StaffRecordIn))
async def create_record(auth: Manager, request: Request) -> StaffEmploymentOut:
    return await records.create_record(auth, request.headers.get(KEY), await request.body())


@router.put("/staff-employments/{employment_id}", openapi_extra=_body(StaffRecordUpdateIn))
async def update_record(auth: Manager, employment_id: str, request: Request) -> StaffEmploymentOut:
    return await records.update_record(auth, employment_id, request.headers.get(KEY), await request.body())
