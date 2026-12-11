"""Authorize M89 writes before claiming a handler-side replay key."""

import re
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from hashlib import sha256
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BeforeValidator, ConfigDict, Field, field_validator
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import guard_of, require
from nexus.core.schemas import Contract
from nexus.modules.m47.service import forbidden, invalid, not_found, own_active_staff, parse, require_key
from nexus.modules.m89 import writes
from nexus.modules.m89.models import _WHITESPACE
from nexus.modules.m89.schemas import OpaqueFileId, PracticalLogEntryOut

router = APIRouter(prefix="/api/v1", tags=["m89"])
_HEADER = idempotency.HEADER.lower().encode()
_ENTITLED = require(None, "M89")
_TRANSACTION = asynccontextmanager(_ENTITLED)
_TRIM = "".join(chr(int(code, 16)) for code in re.findall(r"\\([0-9A-F]{4})", _WHITESPACE))
_UTC_INSTANT = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]+)?)?Z")
_UUID = re.compile(
    r"(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
    r"|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)",
    re.IGNORECASE | re.ASCII,
)


def _trim(value: object) -> object:
    return value.strip(_TRIM) if isinstance(value, str) else value


def _instant(value: object) -> datetime:
    if not isinstance(value, str) or not _UTC_INSTANT.fullmatch(value):
        raise ValueError("Expected a UTC instant")
    if value.partition(".")[2].removesuffix("Z")[6:].strip("0"):
        raise ValueError("Expected a timestamp representable at microsecond precision")
    return datetime.fromisoformat(value)


def _uuid(value: object) -> UUID:
    if not isinstance(value, str) or not _UUID.fullmatch(value):
        raise ValueError("Expected a UUID")
    return UUID(value)


type RecordId = Annotated[str, Field(min_length=1, max_length=128, pattern=r"^[^\x00]+$")]
type Note = Annotated[str, Field(min_length=1, max_length=500, pattern=r"^[^\x00]+$"), BeforeValidator(_trim)]
type Instant = Annotated[datetime, BeforeValidator(_instant)]


class WriteInput(Contract):
    model_config = ConfigDict(strict=True, populate_by_name=False, hide_input_in_errors=True)


class PracticalEntryIn(WriteInput):
    client_id: Annotated[UUID, BeforeValidator(_uuid)]
    competency_id: RecordId
    learner_id: RecordId
    started_at: Instant
    ended_at: Instant
    asset_id: RecordId | None
    note: Note | None
    evidence_file_ids: Annotated[list[OpaqueFileId], Field(max_length=5)]

    @field_validator("evidence_file_ids")
    @classmethod
    def _unique_evidence(cls, ids: list[str]) -> list[str]:
        if len(set(ids)) != len(ids) or any("\x00" in file_id for file_id in ids):
            raise ValueError("Expected distinct opaque evidence file IDs")
        return ids


class PracticalRejectIn(WriteInput):
    note: Note


def _without_key(request: Request) -> list[tuple[bytes, bytes]]:
    return [(name, value) for name, value in request.scope["headers"] if name != _HEADER]


async def _writer(request: Request) -> AsyncIterator[writes.Writer]:
    try:
        async with _TRANSACTION(Request({**request.scope, "headers": _without_key(request)}, request.receive)) as auth:
            if not (auth.grants.has(writes.RECORD) or auth.grants.has(writes.MANAGE)):
                raise forbidden()
            staff_id = await own_active_staff(auth)
            require_key(request.headers.get(idempotency.HEADER))
            idempotency.check_key(request.headers[idempotency.HEADER].strip())
            yield writes.Writer(auth, staff_id)
    except SQLAlchemyError:
        # Statement parameters may contain practical or rejection notes.
        raise ApiError(500, "internal", "Could not save the practical log entry.") from None


_writer.__nexus_guard__ = guard_of(_ENTITLED)  # type: ignore[attr-defined]
PracticalWriter = Annotated[writes.Writer, Depends(_writer, scope="function")]


async def _claim(writer: writes.Writer, request: Request) -> bool:
    ctx = writer.auth.ctx
    scope = ("M89", ctx.tenant.tenant_id, request.url.path, request.headers[idempotency.HEADER].strip())
    key = sha256(repr(scope).encode()).hexdigest()
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    headers = [*_without_key(request), (_HEADER, key.encode())]
    await idempotency.claim(
        ctx.db,
        Request({**request.scope, "headers": headers}, receive),
        ctx.tenant.tenant_id,
        ctx.user_id,
        module="M89",
        replay_from_handler=True,
    )
    return idempotency.replay_status(request) is not None


@router.post("/practical-log-entries", status_code=201, responses={200: {"model": PracticalLogEntryOut}})
async def record_entry(writer: PracticalWriter, request: Request, response: Response) -> PracticalLogEntryOut:
    try:
        data = parse(PracticalEntryIn, await request.body())
        if not timedelta(0) < data.ended_at - data.started_at <= timedelta(days=1):
            raise invalid("endedAt")
    except ApiError:
        await _claim(writer, request)
        raise
    prior = await writer.prior_submission(data.client_id)
    replay = await _claim(writer, request)
    if prior is not None:
        idempotency.answer_replay(response, 200 if replay else None)
        return PracticalLogEntryOut.model_validate(prior, from_attributes=True)
    if replay:
        raise not_found()
    return PracticalLogEntryOut.model_validate(await writes.record(writer, data), from_attributes=True)


@router.post("/practical-log-entries/{entry_id}/sign-off")
async def sign_off_entry(
    writer: PracticalWriter, request: Request, response: Response, entry_id: str
) -> PracticalLogEntryOut:
    await writer.entry(entry_id)
    replay = await _claim(writer, request)
    row = await writes.decide(writer, await writer.entry(entry_id, lock=True), "signed_off", replay=replay)
    if replay:
        idempotency.answer_replay(response, 200)
    return PracticalLogEntryOut.model_validate(row, from_attributes=True)


@router.post("/practical-log-entries/{entry_id}/reject")
async def reject_entry(
    writer: PracticalWriter, request: Request, response: Response, entry_id: str
) -> PracticalLogEntryOut:
    await writer.entry(entry_id)
    replay = await _claim(writer, request)
    data = parse(PracticalRejectIn, await request.body())
    row = await writes.decide(
        writer, await writer.entry(entry_id, lock=True), "rejected", note=data.note, replay=replay
    )
    if replay:
        idempotency.answer_replay(response, 200)
    return PracticalLogEntryOut.model_validate(row, from_attributes=True)
