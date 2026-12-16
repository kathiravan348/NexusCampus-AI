"""Guard M63 request and comment writes before inspecting their bodies."""

import json
import re
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from hashlib import sha256
from typing import Annotated, Literal, Self, get_args
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BeforeValidator, ConfigDict, Field, field_validator, model_validator
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized, guard_of, require
from nexus.core.schemas import Contract
from nexus.modules.m47.service import conflict, forbidden, invalid, own_active_staff, parse, require_key
from nexus.modules.m63 import service, writes
from nexus.modules.m63.schemas import (
    Body,
    DraftText,
    NonemptyText,
    ServiceDeskAiSuggestionOut,
    ServiceRequestEventOut,
    ServiceRequestOut,
    Status,
    Subject,
    _utf16_limit,
)
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m63"])
_HEADER = idempotency.HEADER.lower().encode()
_UUID = re.compile(
    r"(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
    r"|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)",
    re.IGNORECASE | re.ASCII,
)


def _client_id(value: object) -> UUID:
    if not isinstance(value, str) or not _UUID.fullmatch(value):
        raise ValueError("Expected a UUID")
    return UUID(value)


def _id(value: object) -> object:
    if isinstance(value, str) and (len(value.encode("utf-16-le")) > 256 or "\x00" in value):
        raise ValueError("Invalid ID")
    return value


type RecordId = Annotated[str, BeforeValidator(_id), Field(min_length=1)]


class WriteInput(Contract):
    model_config = ConfigDict(strict=True, populate_by_name=False, hide_input_in_errors=True)


class RequestIn(WriteInput):
    client_id: Annotated[UUID, BeforeValidator(_client_id)]
    kind: Literal["request", "complaint", "grievance"]
    catalogue_item_id: RecordId | None
    anonymous: bool
    subject: Subject
    body: Body
    named_person_ids: Annotated[list[RecordId], Field(max_length=10)]
    attachment_file_ids: Annotated[list[RecordId], Field(max_length=5)]

    @field_validator("named_person_ids", "attachment_file_ids")
    @classmethod
    def unique_ids(cls, values: list[str]) -> list[str]:
        if len(values) != len(set(values)):
            raise ValueError("IDs must be unique")
        return values


class CommentIn(WriteInput):
    text: DraftText
    visibility: Literal["requester", "internal"]


class AssignIn(WriteInput):
    staff_profile_id: RecordId


class StatusIn(WriteInput):
    to_status: Status
    note: Annotated[NonemptyText, _utf16_limit(500)] | None


class SuggestionDecisionIn(WriteInput):
    decision: Literal["accepted", "edited", "rejected"]
    edited_text: DraftText | None

    @model_validator(mode="after")
    def validate_edit(self) -> Self:
        if (self.decision == "edited") != (self.edited_text is not None):
            raise invalid("editedText")
        return self


_guard = require(None, "M63")
_transaction = asynccontextmanager(_guard)


@asynccontextmanager
async def _authorise(
    request: Request, *, manage: bool = False, active_staff: bool = False
) -> AsyncIterator[tuple[Authorized, str | None]]:
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    try:
        async with _transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
            if not (auth.grants.has(service.MANAGE) or (not manage and auth.grants.has(writes.CREATE))):
                raise forbidden()
            staff_id = await own_active_staff(auth) if active_staff else None
            require_key(request.headers.get(idempotency.HEADER))
            idempotency.check_key(request.headers[idempotency.HEADER].strip())
            yield auth, staff_id
    except SQLAlchemyError:
        # Query parameters can contain grievance metadata.
        raise ApiError(500, "internal", "Could not save the service desk record.") from None


async def _writer(request: Request) -> AsyncIterator[Authorized]:
    async with _authorise(request) as (auth, _):
        yield auth


async def _manager(request: Request) -> AsyncIterator[Authorized]:
    async with _authorise(request, manage=True) as (auth, _):
        yield auth


async def _decider(request: Request) -> AsyncIterator[tuple[Authorized, str]]:
    async with _authorise(request, manage=True, active_staff=True) as (auth, staff_id):
        assert staff_id is not None
        yield auth, staff_id


_writer.__nexus_guard__ = guard_of(_guard)  # type: ignore[attr-defined]
_manager.__nexus_guard__ = (service.MANAGE, "M63")  # type: ignore[attr-defined]
_decider.__nexus_guard__ = (service.MANAGE, "M63")  # type: ignore[attr-defined]
Writer = Annotated[Authorized, Depends(_writer, scope="function")]
Manager = Annotated[Authorized, Depends(_manager, scope="function")]
Decider = Annotated[tuple[Authorized, str], Depends(_decider, scope="function")]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]


async def _claim(auth: Authorized, request: Request, *, handler_replay: bool = False) -> bytes:
    raw_key = request.headers[idempotency.HEADER].strip()
    ctx = auth.ctx
    scope = ("M63", ctx.tenant.tenant_id, ctx.user_id, request.url.path, raw_key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    await idempotency.claim(
        ctx.db,
        Request({**request.scope, "headers": headers}, receive),
        ctx.tenant.tenant_id,
        ctx.user_id,
        module="M63",
        replay_from_handler=handler_replay,
    )
    return body


@router.post("/service-requests", status_code=201, responses={200: {"model": ServiceRequestOut}})
async def raise_request(writer: Writer, request: Request, response: Response, cipher: Cipher) -> ServiceRequestOut:
    body = await _claim(writer, request, handler_replay=True)
    data = parse(RequestIn, body)
    replay = idempotency.replay_status(request) is not None
    row, created = await writes.raise_request(writer, data, cipher, replay=replay)
    if not created:
        idempotency.answer_replay(response, 200 if replay else None)
    return await service.request_out(row, cipher)


@router.post("/service-requests/{request_id}/comments", status_code=201)
async def add_comment(writer: Writer, request: Request, request_id: str, cipher: Cipher) -> ServiceRequestEventOut:
    row = await writes.lock_request(writer, request_id)
    try:
        body = await _claim(writer, request)
    except idempotency.Replay as replay:
        if (
            not writer.grants.has(service.MANAGE)
            and isinstance(replay.body, dict)
            and replay.body.get("visibility") == "internal"
        ):
            raise invalid("visibility") from None
        raise
    data = parse(CommentIn, body)
    return await service.event_out(await writes.add_comment(writer, row, data, cipher), cipher)


@router.post("/service-requests/{request_id}/assign")
async def assign_request(writer: Manager, request: Request, request_id: str, cipher: Cipher) -> ServiceRequestOut:
    row = await writes.lock_request(writer, request_id)
    await writes.assign_request(writer, row, parse(AssignIn, await _claim(writer, request)))
    return await service.request_out(row, cipher)


@router.post("/service-requests/{request_id}/status")
async def set_status(writer: Writer, request: Request, request_id: str, cipher: Cipher) -> ServiceRequestOut:
    row = await writes.lock_request(writer, request_id)
    if not writer.grants.has(service.MANAGE):
        try:
            requested = json.loads(await request.body())
        except (ValueError, RecursionError):
            requested = None
        if isinstance(requested, dict):
            status = requested.get("toStatus")
            if status in get_args(Status) and status != "withdrawn":
                raise forbidden()
    await writes.set_status(writer, row, parse(StatusIn, await _claim(writer, request)), cipher)
    return await service.request_out(row, cipher)


@router.post("/service-desk-ai-suggestions/{suggestion_id}/decision")
async def decide_suggestion(
    decider: Decider, request: Request, suggestion_id: str, response: Response, cipher: Cipher
) -> ServiceDeskAiSuggestionOut:
    auth, staff_id = decider
    suggestion = await writes.lock_suggestion(auth, suggestion_id)
    body = await _claim(auth, request, handler_replay=True)
    data = parse(SuggestionDecisionIn, body)
    if idempotency.replay_status(request) is not None:
        if suggestion.decided_by_staff_profile_id != staff_id or suggestion.decision != data.decision:
            raise conflict()
        idempotency.answer_replay(response, 200)
    else:
        await writes.decide_suggestion(auth, suggestion, staff_id, data, cipher)
    return await service.suggestion_out(suggestion, cipher)
