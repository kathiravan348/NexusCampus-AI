"""Guard and expose the M90 governance (NEX-486) and policy (NEX-485) writes."""

import re
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta
from hashlib import sha256
from typing import Annotated, Literal, Self
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BeforeValidator, ConfigDict, Field, ValidationError, field_validator, model_validator
from pydantic.alias_generators import to_camel
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import guard_of, require
from nexus.core.schemas import Contract
from nexus.modules.m47.service import own_active_staff, require_key
from nexus.modules.m87.service import JS_WHITESPACE
from nexus.modules.m90 import service, writes
from nexus.modules.m90.models import GovernanceMeeting, GovernanceMinutes, GovernanceMinutesAiSummary, PolicyVersion
from nexus.modules.m90.schemas import (
    GovernanceMeetingOut,
    GovernanceMinutesAiSummaryOut,
    GovernanceMinutesOut,
    GovernanceResolutionOut,
    PolicyAcknowledgementOut,
    PolicyVersionOut,
)

router = APIRouter(prefix="/api/v1", tags=["m90"])
_HEADER = idempotency.HEADER.lower().encode()
_MAX_MEETING = timedelta(hours=12)
_UTC_INSTANT = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]+)?)?Z")
_UUID = re.compile(
    r"(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
    r"|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)",
    re.IGNORECASE | re.ASCII,
)


def _client_id(value: object) -> UUID:
    if not isinstance(value, str) or not _UUID.fullmatch(value):
        raise ValueError("Expected a UUID")
    return UUID(value)


def _record_id(value: object) -> object:
    if not isinstance(value, str) or not value or len(value.encode("utf-16-le")) > 256 or "\x00" in value:
        raise ValueError("Invalid ID")
    return value


def _utc_instant(value: object) -> datetime:
    if not isinstance(value, str) or not _UTC_INSTANT.fullmatch(value):
        raise ValueError("Expected a UTC instant")
    if value.partition(".")[2].removesuffix("Z")[6:].strip("0"):
        raise ValueError("Expected a timestamp representable at microsecond precision")
    return datetime.fromisoformat(value)


def _iso_date(value: object) -> date | None:
    if value is None:
        return None
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        raise ValueError("Expected a calendar date")
    return date.fromisoformat(value)


def _json_int(value: object) -> object:
    return int(value) if isinstance(value, float) and value.is_integer() else value


def _trimmed(limit: int) -> Callable[[object], object]:
    # The contract's `z.string().trim().min(1).max(limit)`: JS whitespace, UTF-16 length.
    def check(value: object) -> object:
        if value is None:
            return None
        if not isinstance(value, str) or "\x00" in value:
            raise ValueError("Invalid text")
        cleaned = value.strip(JS_WHITESPACE)
        if not cleaned or len(cleaned.encode("utf-16-le")) > limit * 2:
            raise ValueError("Invalid text length")
        return cleaned

    return check


type RecordId = Annotated[str, BeforeValidator(_record_id)]
type ClientId = Annotated[UUID, BeforeValidator(_client_id)]
type Instant = Annotated[datetime, BeforeValidator(_utc_instant)]
type Count = Annotated[int, Field(ge=0), BeforeValidator(_json_int)]
type Name = Annotated[str, BeforeValidator(_trimmed(200))]


class WriteInput(Contract):
    model_config = ConfigDict(strict=True, populate_by_name=False, hide_input_in_errors=True)


class AgendaItemIn(WriteInput):
    order: Annotated[int, Field(ge=1), BeforeValidator(_json_int)]
    title: Name
    presenter_staff_profile_id: RecordId | None
    paper_file_ids: Annotated[list[RecordId], Field(max_length=10)]

    @field_validator("paper_file_ids")
    @classmethod
    def unique_files(cls, values: list[str]) -> list[str]:
        if len(values) != len(set(values)):
            raise ValueError("paperFileIds must be unique")
        return values


class MeetingIn(WriteInput):
    client_id: ClientId
    body_id: RecordId
    title: Name
    starts_at: Instant
    ends_at: Instant
    location: Annotated[str | None, BeforeValidator(_trimmed(200))]
    agenda: Annotated[list[AgendaItemIn], Field(min_length=1, max_length=40)]

    @model_validator(mode="after")
    def check_meeting(self) -> Self:
        if any(item.order != index for index, item in enumerate(self.agenda, start=1)):
            raise writes.invalid_field("agenda")
        if self.ends_at <= self.starts_at or self.ends_at - self.starts_at > _MAX_MEETING:
            raise writes.invalid_field("endsAt")
        return self


class CancelIn(WriteInput):
    cancel_reason: Annotated[str, BeforeValidator(_trimmed(300))]


class ResolutionIn(WriteInput):
    client_id: ClientId
    meeting_id: RecordId
    agenda_order: Annotated[int, Field(ge=1), BeforeValidator(_json_int)]
    number: Annotated[str, Field(pattern=r"^[A-Z0-9][A-Z0-9/-]{1,30}$")]
    text: Annotated[str, BeforeValidator(_trimmed(2000))]
    votes_for: Count
    votes_against: Count
    abstentions: Count
    outcome: Literal["passed", "rejected", "deferred"]

    @model_validator(mode="after")
    def votes_match(self) -> Self:
        passed_ok = self.outcome != "passed" or self.votes_for > self.votes_against
        rejected_ok = self.outcome != "rejected" or self.votes_for <= self.votes_against
        if not (passed_ok and rejected_ok):
            raise writes.invalid_field("outcome")
        return self


class SummaryDecisionIn(WriteInput):
    decision: Literal["accepted", "edited", "rejected"]
    edited_summary: Annotated[str | None, BeforeValidator(_trimmed(2000))]

    @model_validator(mode="after")
    def edit_iff_edited(self) -> Self:
        if (self.edited_summary is not None) != (self.decision == "edited"):
            raise writes.invalid_field("editedSummary")
        return self


class ApproveVersionIn(WriteInput):
    effective_from: Annotated[date, BeforeValidator(_iso_date)]
    next_review_on: Annotated[date | None, BeforeValidator(_iso_date)]
    approving_body_id: RecordId | None

    @model_validator(mode="after")
    def review_after_effective(self) -> Self:
        if self.next_review_on is not None and self.next_review_on <= self.effective_from:
            raise writes.invalid_field("nextReviewOn")
        return self


class AcknowledgeIn(WriteInput):
    client_id: ClientId
    policy_version_id: RecordId


def _parse[Input: WriteInput](schema: type[Input], body: bytes) -> Input:
    try:
        return schema.model_validate_json(body or b"null")
    except ValidationError as exc:
        paths: list[str] = []
        for issue in exc.errors(include_input=False):
            loc = issue["loc"]
            if issue["type"] == "extra_forbidden":
                loc = loc[:-1]
            elif issue["type"] in {"json_invalid", "model_type", "model_attributes_type"}:
                loc = ()
            paths.append(".".join(to_camel(part) if isinstance(part, str) else str(part) for part in loc) or "body")
        raise writes.invalid_field(*dict.fromkeys(paths)) from None


def _guard(*, staff: bool, permission: str = service.GOVERNANCE_MANAGE) -> Callable[..., AsyncIterator[writes.Writer]]:
    guard = require(permission, "M90")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[writes.Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                staff_id = await own_active_staff(auth) if staff else None
                require_key(request.headers.get(idempotency.HEADER))
                idempotency.check_key(request.headers[idempotency.HEADER].strip())
                yield writes.Writer(auth, staff_id)
        except SQLAlchemyError:
            # Statement parameters can hold resolution text and reasons.
            raise ApiError(500, "internal", "Could not save the governance record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manager = Annotated[writes.Writer, Depends(_guard(staff=False), scope="function")]
StaffManager = Annotated[writes.Writer, Depends(_guard(staff=True), scope="function")]
PolicyManager = Annotated[
    writes.Writer, Depends(_guard(staff=True, permission=service.POLICY_MANAGE), scope="function")
]
Acknowledger = Annotated[
    writes.Writer, Depends(_guard(staff=False, permission=service.POLICY_ACKNOWLEDGE), scope="function")
]


async def _claim(writer: writes.Writer, request: Request, *, from_handler: bool = False) -> int | None:
    raw_key = request.headers[idempotency.HEADER].strip()
    ctx = writer.auth.ctx
    # Core replay keys are tenant-wide; the mock replays per tenant, viewer, path and key.
    scope = ("M90", ctx.tenant.tenant_id, ctx.user_id, request.url.path, raw_key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    scoped = Request({**request.scope, "headers": headers}, receive)
    await idempotency.claim(
        ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M90", replay_from_handler=from_handler
    )
    return idempotency.replay_status(scoped)


def _meeting(row: GovernanceMeeting) -> GovernanceMeetingOut:
    return GovernanceMeetingOut.model_validate(row, from_attributes=True)


@router.post("/governance-meetings", status_code=201, responses={200: {"model": GovernanceMeetingOut}})
async def schedule_meeting(writer: Manager, request: Request, response: Response) -> GovernanceMeetingOut:
    await _claim(writer, request)
    data = _parse(MeetingIn, await request.body())
    row, created = await writes.schedule_meeting(writer, data)
    if not created:
        response.status_code = 200
    return _meeting(row)


@router.post("/governance-meetings/{meeting_id}/hold")
async def hold_meeting(writer: Manager, request: Request, meeting_id: str) -> GovernanceMeetingOut:
    row = await writer.lock(GovernanceMeeting, meeting_id)
    await _claim(writer, request)
    await writes.hold_meeting(writer, row)
    return _meeting(row)


@router.post("/governance-meetings/{meeting_id}/cancel")
async def cancel_meeting(writer: Manager, request: Request, meeting_id: str) -> GovernanceMeetingOut:
    row = await writer.lock(GovernanceMeeting, meeting_id)
    await _claim(writer, request)
    data = _parse(CancelIn, await request.body())
    await writes.cancel_meeting(writer, row, data)
    return _meeting(row)


@router.post("/governance-resolutions", status_code=201, responses={200: {"model": GovernanceResolutionOut}})
async def record_resolution(writer: StaffManager, request: Request, response: Response) -> GovernanceResolutionOut:
    await _claim(writer, request)
    data = _parse(ResolutionIn, await request.body())
    row, created = await writes.record_resolution(writer, data)
    if not created:
        response.status_code = 200
    return GovernanceResolutionOut.model_validate(row, from_attributes=True)


@router.post("/governance-minutes/{minutes_id}/approve")
async def approve_minutes(writer: StaffManager, request: Request, minutes_id: str) -> GovernanceMinutesOut:
    row = await writer.lock(GovernanceMinutes, minutes_id)
    await _claim(writer, request)
    await writes.approve_minutes(writer, row)
    return GovernanceMinutesOut.model_validate(row, from_attributes=True)


@router.post("/governance-minutes-ai-summaries/{summary_id}/decision")
async def decide_summary(writer: StaffManager, request: Request, summary_id: str) -> GovernanceMinutesAiSummaryOut:
    row = await writer.lock(GovernanceMinutesAiSummary, summary_id)
    await _claim(writer, request)
    data = _parse(SummaryDecisionIn, await request.body())
    await writes.decide_summary(writer, row, data)
    return GovernanceMinutesAiSummaryOut.model_validate(row, from_attributes=True)


@router.post("/policy-versions/{version_id}/approve")
async def approve_version(writer: PolicyManager, request: Request, version_id: str) -> PolicyVersionOut:
    row = await writer.lock(PolicyVersion, version_id)
    await _claim(writer, request)
    data = _parse(ApproveVersionIn, await request.body())
    await writes.approve_version(writer, row, data)
    return PolicyVersionOut.model_validate(row, from_attributes=True)


@router.post("/policy-acknowledgements", status_code=201, responses={200: {"model": PolicyAcknowledgementOut}})
async def acknowledge(writer: Acknowledger, request: Request, response: Response) -> PolicyAcknowledgementOut:
    # Handler-side replay (D178): a replayed key re-resolves the caller's own subject.
    replay = await _claim(writer, request, from_handler=True)
    data = _parse(AcknowledgeIn, await request.body())
    row, created = await writes.acknowledge(writer, data, replay=replay is not None)
    if replay is not None:
        idempotency.answer_replay(response, replay)
    elif not created:
        response.status_code = 200
    return PolicyAcknowledgementOut.model_validate(row, from_attributes=True)
