"""Emergency write validation and routes."""

import re
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import datetime
from hashlib import sha256
from typing import Annotated, Literal, Self
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BeforeValidator, ConfigDict, Field, ValidationError, model_validator
from pydantic.alias_generators import to_camel
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import guard_of, require
from nexus.core.schemas import Contract
from nexus.modules.m47.service import forbidden, own_active_staff, require_key
from nexus.modules.m60.service import JS_WHITESPACE
from nexus.modules.m85 import service, writes
from nexus.modules.m85.models import EmergencyAiDraft, EmergencyEvent
from nexus.modules.m85.schemas import (
    CrisisLogEntryOut,
    EmergencyAiDraftOut,
    EmergencyBroadcastOut,
    EmergencyEventOut,
    MusterEntryOut,
    ReunificationOut,
)

router = APIRouter(prefix="/api/v1", tags=["m85"])
_HEADER = idempotency.HEADER.lower().encode()
_UUID = re.compile(
    r"(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
    r"|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)",
    re.IGNORECASE | re.ASCII,
)
_UTC_DT = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?Z$", re.ASCII)


def _record_id(value: object) -> object:
    if not isinstance(value, str) or not value or len(value.encode("utf-16-le")) > 256 or "\x00" in value:
        raise ValueError("Invalid ID")
    return value


def _client_id(value: object) -> UUID:
    if not isinstance(value, str) or not _UUID.fullmatch(value):
        raise ValueError("Expected a UUID")
    return UUID(value)


def _utc_datetime(value: object) -> datetime:
    if not isinstance(value, str) or not _UTC_DT.fullmatch(value):
        raise ValueError("Expected a UTC date-time")
    return datetime.fromisoformat(value)


def _trimmed(limit: int) -> Callable[[object], object]:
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
type UtcInstant = Annotated[datetime, BeforeValidator(_utc_datetime)]


class WriteInput(Contract):
    model_config = ConfigDict(strict=True, populate_by_name=False, hide_input_in_errors=True)


class FinishIn(WriteInput):
    client_id: ClientId
    device_id: RecordId | None


class EventIn(FinishIn):
    campus_id: RecordId | None
    kind: Literal["fire", "lockdown", "shelter", "weather", "evacuation", "medical", "other"]
    mode: Literal["drill", "real"]
    title: Annotated[str, BeforeValidator(_trimmed(200))]


class BroadcastIn(WriteInput):
    event_id: RecordId
    channels: Annotated[list[Literal["push", "sms", "email", "panel"]], Field(min_length=1, max_length=4)]
    audiences: Annotated[list[Literal["staff", "guardians", "learners", "visitors"]], Field(min_length=1, max_length=4)]
    message: Annotated[str, BeforeValidator(_trimmed(500))]
    ai_draft_id: RecordId | None

    @model_validator(mode="after")
    def unique_lists(self) -> Self:
        if len(set(self.channels)) != len(self.channels):
            raise writes.invalid_field("channels")
        if len(set(self.audiences)) != len(self.audiences):
            raise writes.invalid_field("audiences")
        return self


class CrisisIn(WriteInput):
    event_id: RecordId
    kind: Literal["decision", "update", "action"]
    text: Annotated[str, BeforeValidator(_trimmed(1000))]


class DecisionIn(WriteInput):
    decision: Literal["accepted", "edited", "rejected"]
    text: Annotated[str | None, BeforeValidator(_trimmed(2000))] = None

    @model_validator(mode="after")
    def edited_text(self) -> Self:
        if self.decision == "edited" and self.text is None:
            raise writes.invalid_field("text")
        if self.decision != "edited" and "text" in self.model_fields_set:
            raise writes.invalid_field("body")
        return self


class OfflineIn(WriteInput):
    event_id: RecordId
    client_id: ClientId
    device_id: RecordId | None


class MusterIn(OfflineIn):
    person_kind: Literal["learner", "staff", "visitor"]
    person_ref_id: RecordId
    status: Literal["safe", "missing", "injured", "off_site", "released"]
    assembly_point: Annotated[str | None, BeforeValidator(_trimmed(60))]
    at: UtcInstant


class ReunificationIn(OfflineIn):
    learner_id: RecordId
    collector_kind: Literal["guardian", "authorised_person", "staff", "transport"]
    collector_ref_id: RecordId | None
    verification: Literal["photo_id", "password", "known_to_staff", "pin"]
    released_at: UtcInstant

    @model_validator(mode="after")
    def collector_ref(self) -> Self:
        if (self.collector_kind in ("guardian", "authorised_person")) != (self.collector_ref_id is not None):
            raise writes.invalid_field("collectorRefId")
        return self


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


def _guard(
    permission: str | None,
    *,
    require_idempotency: bool,
) -> Callable[..., AsyncIterator[writes.Writer]]:
    guard = require(permission, "M85")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[writes.Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                if permission is None and not (auth.grants.has(service.MANAGE) or auth.grants.has(service.SEND)):
                    raise forbidden()
                staff_id = await own_active_staff(auth)
                if require_idempotency:
                    require_key(request.headers.get(idempotency.HEADER))
                    idempotency.check_key(request.headers[idempotency.HEADER].strip())
                yield writes.Writer(auth, staff_id)
        except SQLAlchemyError:
            raise ApiError(500, "internal", "Could not save the emergency record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manager = Annotated[writes.Writer, Depends(_guard(service.MANAGE, require_idempotency=True), scope="function")]
Sender = Annotated[writes.Writer, Depends(_guard(service.SEND, require_idempotency=True), scope="function")]
Decider = Annotated[writes.Writer, Depends(_guard(None, require_idempotency=True), scope="function")]
Recorder = Annotated[writes.Writer, Depends(_guard(service.MUSTER, require_idempotency=False), scope="function")]


async def _claim(writer: writes.Writer, request: Request) -> None:
    raw_key = request.headers[idempotency.HEADER].strip()
    ctx = writer.auth.ctx
    scope = ("M85", ctx.tenant.tenant_id, ctx.user_id, request.url.path, raw_key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    scoped = Request({**request.scope, "headers": headers}, receive)
    await idempotency.claim(ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M85")


@router.post("/emergency-events", status_code=201)
async def start(writer: Manager, request: Request, response: Response) -> EmergencyEventOut:
    await _claim(writer, request)
    row, created = await writes.start(writer, _parse(EventIn, await request.body()))
    if not created:
        response.status_code = 200
    return EmergencyEventOut.model_validate(row, from_attributes=True)


@router.post("/emergency-events/{event_id}/end")
async def end(writer: Manager, request: Request, event_id: str) -> EmergencyEventOut:
    row = await service.own_row(writer.auth, EmergencyEvent, event_id, lock=True)
    await _claim(writer, request)
    row = await writes.finish(writer, row, "ended", _parse(FinishIn, await request.body()))
    return EmergencyEventOut.model_validate(row, from_attributes=True)


@router.post("/emergency-events/{event_id}/cancel")
async def cancel(writer: Manager, request: Request, event_id: str) -> EmergencyEventOut:
    row = await service.own_row(writer.auth, EmergencyEvent, event_id, lock=True)
    await _claim(writer, request)
    row = await writes.finish(writer, row, "cancelled", _parse(FinishIn, await request.body()))
    return EmergencyEventOut.model_validate(row, from_attributes=True)


@router.post("/emergency-broadcasts", status_code=201)
async def broadcast(writer: Sender, request: Request) -> EmergencyBroadcastOut:
    await _claim(writer, request)
    row = await writes.broadcast(writer, _parse(BroadcastIn, await request.body()))
    return EmergencyBroadcastOut.model_validate(row, from_attributes=True)


@router.post("/crisis-log", status_code=201)
async def crisis(writer: Manager, request: Request) -> CrisisLogEntryOut:
    await _claim(writer, request)
    cipher: FieldCipher = request.app.state.field_cipher
    row = await writes.crisis(writer, _parse(CrisisIn, await request.body()), cipher)
    return await service.crisis_out(row, cipher)


@router.post("/emergency-ai-drafts/{draft_id}/decide")
async def decide(writer: Decider, request: Request, draft_id: str) -> EmergencyAiDraftOut:
    row = await service.own_row(writer.auth, EmergencyAiDraft, draft_id, lock=True)
    await _claim(writer, request)
    writes.ensure_pending(row)
    await writes.decide(writer, row, _parse(DecisionIn, await request.body()))
    return EmergencyAiDraftOut.model_validate(row, from_attributes=True)


@router.post("/muster-entries", status_code=201)
async def muster(writer: Recorder, request: Request, response: Response) -> MusterEntryOut:
    row, created = await writes.muster(writer, _parse(MusterIn, await request.body()))
    if not created:
        response.status_code = 200
    return MusterEntryOut.model_validate(row, from_attributes=True)


@router.post("/reunifications", status_code=201)
async def reunify(writer: Recorder, request: Request, response: Response) -> ReunificationOut:
    row, created = await writes.reunify(writer, _parse(ReunificationIn, await request.body()))
    if not created:
        response.status_code = 200
    return ReunificationOut.model_validate(row, from_attributes=True)
