"""M38 endpoints: support plans, goals, accommodations, sessions and goal progress, and the two staff writes (shapes,
access and errors as `m38.ts`, NEX-305). No route calls a model."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request, Response

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m38 import service
from nexus.modules.m38.schemas import (
    AccommodationOut,
    GoalProgressIn,
    GoalProgressOut,
    SupportGoalOut,
    SupportPlanOut,
    SupportSessionIn,
    SupportSessionOut,
)

router = APIRouter(prefix="/api/v1", tags=["m38 inclusion"])
Reader = Annotated[Authorized, Depends(require(service.READ, "M38"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
LearnerId = Annotated[str | None, Query(alias="learnerId")]


def _body(schema: type[SupportSessionIn] | type[GoalProgressIn]) -> dict[str, Any]:
    return {
        "requestBody": {
            "required": True,
            "content": {"application/json": {"schema": schema.model_json_schema(by_alias=True)}},
        }
    }


@router.get("/support-plans")
async def plans(auth: Reader, page: Paging, learner_id: LearnerId = None) -> Page[SupportPlanOut]:
    return await service.plans(auth, page, learner_id)


@router.get("/support-plans/{plan_id}")
async def plan(auth: Reader, plan_id: str) -> SupportPlanOut:
    return await service.plan(auth, plan_id)


@router.get("/support-plans/{plan_id}/goals")
async def goals(auth: Reader, plan_id: str, page: Paging) -> Page[SupportGoalOut]:
    return await service.goals(auth, plan_id, page)


@router.get("/support-plans/{plan_id}/accommodations")
async def accommodations(auth: Reader, plan_id: str, page: Paging) -> Page[AccommodationOut]:
    return await service.accommodations(auth, plan_id, page)


@router.get("/support-plans/{plan_id}/sessions")
async def sessions(auth: Reader, plan_id: str, page: Paging) -> Page[SupportSessionOut]:
    return await service.sessions(auth, plan_id, page)


@router.get("/support-plans/{plan_id}/progress")
async def progress(auth: Reader, plan_id: str, page: Paging) -> Page[GoalProgressOut]:
    return await service.progress(auth, plan_id, page)


# The body is read after the guard so malformed JSON cannot mask a disabled module or missing permission;
# `Idempotency-Key` is required: the guard replays it inside the key window, the stored recorder and key after it.
@router.post("/support-plans/{plan_id}/sessions", status_code=201, openapi_extra=_body(SupportSessionIn))
async def record_session(auth: Reader, plan_id: str, request: Request, response: Response) -> SupportSessionOut:
    key = request.headers.get("Idempotency-Key")
    out, created = await service.record_session(auth, plan_id, key, await request.body())
    if not created:
        response.status_code = 200
    return out


@router.post("/support-plans/{plan_id}/goals/{goal_id}/progress", status_code=201, openapi_extra=_body(GoalProgressIn))
async def record_progress(
    auth: Reader, plan_id: str, goal_id: str, request: Request, response: Response
) -> GoalProgressOut:
    key = request.headers.get("Idempotency-Key")
    out, created = await service.record_progress(auth, plan_id, goal_id, key, await request.body())
    if not created:
        response.status_code = 200
    return out
