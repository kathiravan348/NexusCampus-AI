"""Guard and expose the nine online appraisal writes."""

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from nexus.core import idempotency
from nexus.core.permissions import guard_of, require
from nexus.modules.m47.service import forbidden, own_active_staff, require_key
from nexus.modules.m50 import review_writes, service, writes
from nexus.modules.m50.router import Cipher
from nexus.modules.m50.schemas import AppraisalAiSuggestionOut, AppraisalReviewOut, StaffGoalOut, StaffObservationOut

router = APIRouter(prefix="/api/v1", tags=["m50"])


def _guard(*, handler_replay: bool = False, manage: bool = False) -> Callable[..., AsyncIterator[writes.Writer]]:
    guard = require(None, "M50")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request, response: Response) -> AsyncIterator[writes.Writer]:
        # Keep the core session, CSRF and entitlement guard, and claim the original
        # request only after M50 has checked permission and the active staff profile.
        header = idempotency.HEADER.lower().encode()
        scope = {
            **request.scope,
            "headers": [(name, value) for name, value in request.scope["headers"] if name != header],
        }
        async with transaction(Request(scope, request.receive)) as auth:
            manager = auth.grants.has(service.MANAGE)
            if not manager and not auth.grants.has(service.READ):
                raise forbidden()
            staff_id = await own_active_staff(auth)
            require_key(request.headers.get(idempotency.HEADER))
            if manage and not manager:
                raise forbidden()
            await idempotency.claim(
                auth.ctx.db,
                request,
                auth.ctx.tenant.tenant_id,
                auth.ctx.user_id,
                module="M50",
                replay_from_handler=handler_replay,
            )
            status = idempotency.replay_status(request)
            if status is not None:
                idempotency.answer_replay(response, status)
            yield writes.Writer(auth, staff_id, manager, status is not None)

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Create = Annotated[writes.Writer, Depends(_guard(), scope="function")]
RecordObservation = Annotated[writes.Writer, Depends(_guard(manage=True), scope="function")]
Update = Annotated[writes.Writer, Depends(_guard(handler_replay=True), scope="function")]


@router.post("/staff-goals", status_code=201)
async def create_goal(writer: Create, request: Request) -> StaffGoalOut:
    return await writes.create_goal(writer, await request.body())


@router.post("/staff-goals/{goal_id}/status")
async def goal_status(writer: Update, goal_id: str, request: Request) -> StaffGoalOut:
    return await writes.goal_status(writer, goal_id, await request.body())


@router.post("/staff-observations", status_code=201)
async def record_observation(writer: RecordObservation, request: Request, cipher: Cipher) -> StaffObservationOut:
    return await writes.record_observation(writer, await request.body(), cipher)


@router.post("/staff-observations/{observation_id}/share")
async def share_observation(writer: Update, observation_id: str, cipher: Cipher) -> StaffObservationOut:
    return await writes.observation_status(writer, observation_id, "shared", cipher)


@router.post("/staff-observations/{observation_id}/acknowledge")
async def acknowledge_observation(writer: Update, observation_id: str, cipher: Cipher) -> StaffObservationOut:
    return await writes.observation_status(writer, observation_id, "acknowledged", cipher)


@router.post("/appraisal-reviews/{review_id}/self-review")
async def self_review(writer: Update, review_id: str, request: Request, cipher: Cipher) -> AppraisalReviewOut:
    return await review_writes.self_review(writer, review_id, await request.body(), cipher)


@router.post("/appraisal-reviews/{review_id}/manager-review")
async def manager_review(writer: Update, review_id: str, request: Request, cipher: Cipher) -> AppraisalReviewOut:
    return await review_writes.manager_review(writer, review_id, await request.body(), cipher)


@router.post("/appraisal-reviews/{review_id}/sign-off")
async def sign_off(writer: Update, review_id: str, cipher: Cipher) -> AppraisalReviewOut:
    return await review_writes.sign_off(writer, review_id, cipher)


@router.post("/appraisal-ai-suggestions/{suggestion_id}/decision")
async def decide_suggestion(
    writer: Update, suggestion_id: str, request: Request, cipher: Cipher
) -> AppraisalAiSuggestionOut:
    return await review_writes.decide_suggestion(writer, suggestion_id, await request.body(), cipher)
