"""Guard and expose the five online M88 writes: return runs and archive legal hold (NEX-484)."""

import re
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from hashlib import sha256
from typing import Annotated, Literal, Self
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BeforeValidator, ConfigDict, ValidationError, model_validator
from pydantic.alias_generators import to_camel
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import guard_of, require
from nexus.core.schemas import Contract
from nexus.modules.m47.service import own_active_staff, require_key
from nexus.modules.m87.service import JS_WHITESPACE
from nexus.modules.m88 import service, writes
from nexus.modules.m88.models import ArchiveRecord, StatutoryReturnRun
from nexus.modules.m88.schemas import ArchiveRecordOut, StatutoryReturnRunOut

router = APIRouter(prefix="/api/v1", tags=["m88"])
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


def _record_id(value: object) -> object:
    if not isinstance(value, str) or not value or len(value.encode("utf-16-le")) > 256 or "\x00" in value:
        raise ValueError("Invalid ID")
    return value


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


class WriteInput(Contract):
    model_config = ConfigDict(strict=True, populate_by_name=False, hide_input_in_errors=True)


class RunIn(WriteInput):
    client_id: Annotated[UUID, BeforeValidator(_client_id)]
    pack_id: RecordId
    institution_id: RecordId
    period_label: Annotated[str, BeforeValidator(_trimmed(40))]


class SubmitIn(WriteInput):
    authority_reference: Annotated[str | None, BeforeValidator(_trimmed(100))]


class OutcomeIn(WriteInput):
    outcome: Literal["accepted", "rejected"]
    rejection_note: Annotated[str | None, BeforeValidator(_trimmed(1000))]

    @model_validator(mode="after")
    def note_iff_rejected(self) -> Self:
        if (self.rejection_note is not None) != (self.outcome == "rejected"):
            raise writes.invalid_field("rejectionNote")
        return self


class LegalHoldIn(WriteInput):
    legal_hold: bool
    note: Annotated[str | None, BeforeValidator(_trimmed(300))]

    @model_validator(mode="after")
    def note_iff_hold(self) -> Self:
        if (self.note is not None) != self.legal_hold:
            raise writes.invalid_field("note")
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


def _guard(permission: str, *, staff: bool) -> Callable[..., AsyncIterator[writes.Writer]]:
    guard = require(permission, "M88")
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
            # Statement parameters can hold notes and references.
            raise ApiError(500, "internal", "Could not save the statutory return or archive record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Preparer = Annotated[writes.Writer, Depends(_guard(service.RETURN_MANAGE, staff=True), scope="function")]
ReturnManager = Annotated[writes.Writer, Depends(_guard(service.RETURN_MANAGE, staff=False), scope="function")]
ArchiveManager = Annotated[writes.Writer, Depends(_guard(service.ARCHIVE_MANAGE, staff=False), scope="function")]


async def _claim(writer: writes.Writer, request: Request) -> None:
    raw_key = request.headers[idempotency.HEADER].strip()
    ctx = writer.auth.ctx
    # Core replay keys are tenant-wide; the mock replays per tenant, viewer, path and key.
    scope = ("M88", ctx.tenant.tenant_id, ctx.user_id, request.url.path, raw_key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    await idempotency.claim(
        ctx.db, Request({**request.scope, "headers": headers}, receive), ctx.tenant.tenant_id, ctx.user_id, module="M88"
    )


def _run(row: StatutoryReturnRun) -> StatutoryReturnRunOut:
    return StatutoryReturnRunOut.model_validate(row, from_attributes=True)


@router.post("/statutory-return-runs", status_code=201, responses={200: {"model": StatutoryReturnRunOut}})
async def start_run(writer: Preparer, request: Request, response: Response) -> StatutoryReturnRunOut:
    await _claim(writer, request)
    data = _parse(RunIn, await request.body())
    row, created = await writes.start_run(writer, data)
    if not created:
        response.status_code = 200
    return _run(row)


@router.post("/statutory-return-runs/{run_id}/validate")
async def validate_run(writer: ReturnManager, request: Request, run_id: str) -> StatutoryReturnRunOut:
    row = await writer.lock(StatutoryReturnRun, run_id)
    await _claim(writer, request)
    await writes.validate_run(writer, row)
    return _run(row)


@router.post("/statutory-return-runs/{run_id}/submit")
async def submit_run(writer: Preparer, request: Request, run_id: str) -> StatutoryReturnRunOut:
    row = await writer.lock(StatutoryReturnRun, run_id)
    await _claim(writer, request)
    data = _parse(SubmitIn, await request.body())
    await writes.submit_run(writer, row, data)
    return _run(row)


@router.post("/statutory-return-runs/{run_id}/outcome")
async def record_outcome(writer: ReturnManager, request: Request, run_id: str) -> StatutoryReturnRunOut:
    row = await writer.lock(StatutoryReturnRun, run_id)
    await _claim(writer, request)
    data = _parse(OutcomeIn, await request.body())
    await writes.record_outcome(writer, row, data)
    return _run(row)


@router.post("/archive-records/{record_id}/legal-hold")
async def set_legal_hold(writer: ArchiveManager, request: Request, record_id: str) -> ArchiveRecordOut:
    row = await writer.lock(ArchiveRecord, record_id)
    await _claim(writer, request)
    data = _parse(LegalHoldIn, await request.body())
    await writes.set_legal_hold(writer, row, data)
    return ArchiveRecordOut.model_validate(row, from_attributes=True)
