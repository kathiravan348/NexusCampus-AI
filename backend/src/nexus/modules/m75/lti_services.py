"""LTI Advantage services (M75, D293): a tool reads its class list and sends scores.

A score becomes an unpublished mark of an assessment that a person linked to the tool. Publishing stays with people, and
a mark that a person changed afterwards is never written over.
"""

from datetime import UTC, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated, Any

from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError
from nexus.core.ids import new_id
from nexus.core.request_context import app_settings
from nexus.core.tenancy import TenantContext
from nexus.modules.m20.models import Assessment, MarkEntry
from nexus.modules.m75 import lti
from nexus.modules.m75.lti_models import LtiLineItem, LtiScore, LtiTool
from nexus.modules.m75.lti_token import body_of

router = APIRouter(prefix="/api/v1/lti", tags=["m75 lti"], include_in_schema=False)


def _answer(content: Any, kind: str) -> JSONResponse:
    return JSONResponse(content, media_type=f"application/vnd.ims.{kind}+json")


@router.get("/contexts/{offering_id}/memberships")
async def memberships(request: Request, offering_id: str) -> JSONResponse:
    async with lti.tool_call(request, "m") as (session, ctx, tool):
        offering = await lti.offering_of(session, tool, offering_id)
        people = await lti.members_of(session, offering)
        await _record(session, ctx, "m75.ltiMembership.read", "subjectOffering", offering_id)
    members = [
        {
            "status": "Active",
            "user_id": item.person_id,
            "roles": [f"{lti.ROLE}{item.role}"],
            **({"name": item.name} if tool.shares_names else {}),
        }
        for item in people
    ]
    content = {"id": str(request.url), "context": {"id": offering_id}, "members": members}
    return _answer(content, "lti-nrps.v2.membershipcontainer")


def _line_item(request: Request, row: Assessment) -> dict[str, Any]:
    base = app_settings(request).api_public_url.rstrip("/")
    place = f"{base}/api/v1/lti/contexts/{row.subject_offering_id}/lineitems/{row.id}"
    return {"id": place, "label": row.name, "scoreMaximum": float(row.max_marks), "resourceId": row.id}


def _own_items(tool: LtiTool, offering_id: str) -> Any:
    return (
        select(Assessment)
        .join(LtiLineItem, LtiLineItem.assessment_id == Assessment.id)
        .where(LtiLineItem.tool_id == tool.id, Assessment.subject_offering_id == offering_id)
        .order_by(Assessment.id)
    )


async def _item(session: AsyncSession, tool: LtiTool, offering_id: str, item_id: str) -> Assessment:
    await lti.offering_of(session, tool, offering_id)
    row: Assessment | None = await session.scalar(_own_items(tool, offering_id).where(Assessment.id == item_id))
    if row is None:
        raise lti.not_found()
    return row


@router.get("/contexts/{offering_id}/lineitems")
async def line_items(request: Request, offering_id: str) -> JSONResponse:
    async with lti.tool_call(request, "l") as (session, _, tool):
        await lti.offering_of(session, tool, offering_id)
        rows = list(await session.scalars(_own_items(tool, offering_id)))
        return _answer([_line_item(request, row) for row in rows], "lis.v2.lineitemcontainer")


@router.get("/contexts/{offering_id}/lineitems/{item_id}")
async def line_item(request: Request, offering_id: str, item_id: str) -> JSONResponse:
    async with lti.tool_call(request, "l") as (session, _, tool):
        return _answer(_line_item(request, await _item(session, tool, offering_id, item_id)), "lis.v2.lineitem")


@router.get("/contexts/{offering_id}/lineitems/{item_id}/results")
async def results(request: Request, offering_id: str, item_id: str) -> JSONResponse:
    """Only marks this tool sent itself: a mark a person gave is not the tool's business."""
    async with lti.tool_call(request, "r") as (session, ctx, tool):
        item = await _item(session, tool, offering_id, item_id)
        place = _line_item(request, item)["id"]
        rows = [
            {
                "id": f"{place}/results/{member.person_id}",
                "scoreOf": place,
                "userId": member.person_id,
                "resultScore": float(mark.marks),
                "resultMaximum": float(item.max_marks),
            }
            for member in await lti.members_of(session, await lti.offering_of(session, tool, offering_id))
            if member.learner_id is not None
            and (mark := await _sent_mark(session, item.id, member.learner_id)) is not None
            and mark.marks is not None
        ]
        await _record(session, ctx, "m75.ltiResult.read", "assessment", item.id)
        return _answer(rows, "lis.v2.resultcontainer")


async def _sent_mark(session: AsyncSession, assessment_id: str, learner_id: str) -> MarkEntry | None:
    stmt = select(MarkEntry).join(
        LtiScore,
        (LtiScore.assessment_id == MarkEntry.assessment_id)
        & (LtiScore.learner_id == MarkEntry.learner_id)
        & (LtiScore.entered_at == MarkEntry.entered_at),
    )
    return await session.scalar(
        stmt.where(MarkEntry.assessment_id == assessment_id, MarkEntry.learner_id == learner_id)
    )


class ScoreIn(BaseModel):
    """What the standard sends; other fields (a comment, for one) are not kept."""

    model_config = ConfigDict(extra="ignore")
    userId: Annotated[str, Field(min_length=1, max_length=128)]
    timestamp: AwareDatetime
    activityProgress: str
    gradingProgress: str
    scoreGiven: Annotated[Decimal, Field(ge=0, le=100_000)] | None = None
    scoreMaximum: Annotated[Decimal, Field(gt=0, le=100_000)] | None = None


def _conflict(why: str) -> ApiError:
    return ApiError(409, "conflict", why)


@router.post("/contexts/{offering_id}/lineitems/{item_id}/scores", status_code=204)
async def score(request: Request, offering_id: str, item_id: str) -> Response:
    raw = await body_of(request)
    async with lti.tool_call(request, "s") as (session, ctx, tool):
        item = await _item(session, tool, offering_id, item_id)
        try:
            data = ScoreIn.model_validate_json(raw)
        except ValidationError:
            raise ApiError(400, "invalid_request", "The score is not valid.") from None
        members = await lti.members_of(session, await lti.offering_of(session, tool, offering_id))
        learner = next((m.learner_id for m in members if m.person_id == data.userId and m.learner_id), None)
        if learner is None:
            raise ApiError(400, "invalid_request", "This person is not a learner here.")
        if data.gradingProgress == "FullyGraded" and data.scoreGiven is not None:
            await _write(session, ctx, tool, item, learner, data)
    return Response(status_code=204)


async def _write(
    session: AsyncSession, ctx: TenantContext, tool: LtiTool, item: Assessment, learner: str, data: ScoreIn
) -> None:
    if item.status not in ("open", "marking") or item.rubric_id is not None:
        raise _conflict("This assessment does not take scores now.")
    if data.scoreMaximum is None or data.scoreGiven is None or data.scoreGiven > data.scoreMaximum:
        raise ApiError(400, "invalid_request", "The score is above its maximum.")
    # Two scores for one learner wait for each other, also before there is a row to lock.
    await session.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 20))"), {"k": f"{item.id}|{learner}"})
    last = await session.get(LtiScore, (ctx.tenant_id, item.id, learner))
    if last is not None and data.timestamp <= last.scored_at:
        raise _conflict("A newer score is already here.")
    mark = await session.scalar(
        select(MarkEntry).where(MarkEntry.assessment_id == item.id, MarkEntry.learner_id == learner)
    )
    if mark is not None and (last is None or mark.entered_at != last.entered_at):
        raise _conflict("A person has marked this learner.")
    share = data.scoreGiven / data.scoreMaximum * item.max_marks
    now = datetime.now(UTC)
    values = {
        "marks": (share * 2).quantize(Decimal(1), ROUND_HALF_UP) / 2,  # marks go in halves
        "absent": False,
        "rubric_scores": None,
        "remark": None,
        "entered_by_staff_profile_id": tool.responsible_staff_profile_id,
        "device_id": None,
        "entered_at": now,
    }
    entry_id = mark.id if mark is not None else new_id("mrk").replace("_", "-", 1)
    keys = {"tenant_id": ctx.tenant_id, "assessment_id": item.id, "learner_id": learner}
    entry = insert(MarkEntry).values(id=entry_id, **keys, **values)
    await session.execute(entry.on_conflict_do_update(constraint="uq_mark_entries_learner", set_=values))
    times = {"scored_at": data.timestamp, "entered_at": now}
    row = insert(LtiScore).values(**keys, **times)
    await session.execute(
        row.on_conflict_do_update(index_elements=["tenant_id", "assessment_id", "learner_id"], set_=times)
    )
    await _record(session, ctx, "m75.ltiScore.received", "markEntry", entry_id, "marks")


async def _record(session: AsyncSession, ctx: TenantContext, action: str, kind: str, row_id: str, *names: str) -> None:
    entry = AuditInput(
        action=action,
        actor_kind="api_client",
        actor_id=ctx.client,
        target_type=kind,
        target_id=row_id,
        changes=changes(*names),
    )
    await record_audit(session, ctx, entry)
