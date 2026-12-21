"""Guard and expose the M60 visitor passes, gate log (L3) and gate restrictions writes (NEX-607)."""

import re
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta
from hashlib import sha256
from typing import Annotated, Self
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
from nexus.modules.m47.service import own_active_staff, require_key
from nexus.modules.m53 import gate
from nexus.modules.m60 import service, writes
from nexus.modules.m60.models import GateRestriction, VisitorPass
from nexus.modules.m60.schemas import (
    GateDirection,
    GateLogEntryOut,
    GateMethod,
    GateRestrictionKind,
    GateRestrictionOut,
    GateSubjectKind,
    IdDocumentKind,
    VisitorKind,
    VisitorPassOut,
)

router = APIRouter(prefix="/api/v1", tags=["m60"])
_HEADER = idempotency.HEADER.lower().encode()
_SEVEN_DAYS = timedelta(days=7)
_UUID = re.compile(
    r"(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
    r"|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)",
    re.IGNORECASE | re.ASCII,
)
_UTC_DT = re.compile(
    r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?Z$",
    re.ASCII,
)


def _record_id(value: object) -> object:
    if not isinstance(value, str) or not value or len(value.encode("utf-16-le")) > 256 or "\x00" in value:
        raise ValueError("Invalid ID")
    return value


def _client_id(value: object) -> UUID:
    if not isinstance(value, str) or not _UUID.fullmatch(value):
        raise ValueError("Expected a UUID")
    return UUID(value)


def _iso_date(value: object) -> date | None:
    if value is None:
        return None
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        raise ValueError("Expected a calendar date")
    return date.fromisoformat(value)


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
        cleaned = value.strip(service.JS_WHITESPACE)
        if not cleaned or len(cleaned.encode("utf-16-le")) > limit * 2:
            raise ValueError("Invalid text length")
        return cleaned

    return check


type RecordId = Annotated[str, BeforeValidator(_record_id)]
type ClientId = Annotated[UUID, BeforeValidator(_client_id)]
type Day = Annotated[date, BeforeValidator(_iso_date)]
type OptionalDay = Annotated[date | None, BeforeValidator(_iso_date)]
type UtcInstant = Annotated[datetime, BeforeValidator(_utc_datetime)]


class WriteInput(Contract):
    model_config = ConfigDict(strict=True, populate_by_name=False, hide_input_in_errors=True)


class VisitorPassCreateIn(WriteInput):
    campus_id: RecordId
    visitor_name: Annotated[str, BeforeValidator(_trimmed(200))]
    visitor_phone: Annotated[str | None, Field(pattern=r"^\+[1-9][0-9]{6,14}$")] = None
    organisation: Annotated[str | None, BeforeValidator(_trimmed(100))] = None
    kind: VisitorKind
    purpose: Annotated[str, BeforeValidator(_trimmed(200))]
    host_staff_profile_id: RecordId | None = None
    expected_from: UtcInstant
    expected_to: UtcInstant

    @model_validator(mode="after")
    def valid_window(self) -> Self:
        delta = self.expected_to - self.expected_from
        if delta <= timedelta(0):
            raise writes.invalid_field("expectedTo")
        if delta > _SEVEN_DAYS:
            raise writes.invalid_field("expectedTo")
        return self


class VisitorCheckInIn(WriteInput):
    id_document_kind: IdDocumentKind | None = None
    id_document_last4: Annotated[str | None, Field(pattern=r"^[A-Za-z0-9]{4}$")] = None
    badge_number: Annotated[str | None, BeforeValidator(_trimmed(20))] = None

    @model_validator(mode="after")
    def document_pair(self) -> Self:
        if (self.id_document_kind is None) != (self.id_document_last4 is None):
            raise writes.invalid_field("idDocumentLast4")
        return self


class VisitorDenyIn(WriteInput):
    reason: Annotated[str, BeforeValidator(_trimmed(300))]


class GateLogEntryIn(WriteInput):
    campus_id: RecordId
    gate_id: RecordId
    at: UtcInstant
    direction: GateDirection
    subject_kind: GateSubjectKind
    subject_ref_id: RecordId | None = None
    vehicle_plate: Annotated[str | None, Field(pattern=r"^[A-Z0-9][A-Z0-9 -]{1,14}$")] = None
    method: GateMethod
    corrects_entry_id: RecordId | None = None
    client_id: ClientId
    device_id: RecordId | None = None

    @model_validator(mode="after")
    def gate_subject(self) -> Self:
        is_vehicle = self.subject_kind == "vehicle"
        wrong: list[str] = []
        if is_vehicle == (self.subject_ref_id is not None):
            wrong.append("subjectRefId")
        if is_vehicle != (self.vehicle_plate is not None):
            wrong.append("vehiclePlate")
        if wrong:
            raise writes.invalid_field(*wrong)
        return self


class GateRestrictionCreateIn(WriteInput):
    kind: GateRestrictionKind
    subject_name: Annotated[str, BeforeValidator(_trimmed(200))]
    learner_id: RecordId | None = None
    note: Annotated[str, BeforeValidator(_trimmed(500))]
    active_from: Day
    active_to: OptionalDay = None

    @model_validator(mode="after")
    def restriction_rules(self) -> Self:
        wrong: list[str] = []
        if (self.kind == "deny_entry") == (self.learner_id is not None):
            wrong.append("learnerId")
        if self.active_to is not None and self.active_to < self.active_from:
            wrong.append("activeTo")
        if wrong:
            raise writes.invalid_field(*wrong)
        return self


class GateRestrictionEndIn(WriteInput):
    active_to: Day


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
    permission: str,
    *,
    require_idempotency: bool,
) -> Callable[..., AsyncIterator[writes.Writer]]:
    guard = require(permission, "M60")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[writes.Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                staff_id = await own_active_staff(auth)
                if require_idempotency:
                    require_key(request.headers.get(idempotency.HEADER))
                    idempotency.check_key(request.headers[idempotency.HEADER].strip())
                yield writes.Writer(auth, staff_id)
        except SQLAlchemyError:
            raise ApiError(500, "internal", "Could not save the visitor record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manager = Annotated[writes.Writer, Depends(_guard(service.VISITOR_MANAGE, require_idempotency=True), scope="function")]
Recorder = Annotated[writes.Writer, Depends(_guard(service.GATE_RECORD, require_idempotency=False), scope="function")]


def _cipher(request: Request) -> FieldCipher:
    cipher: FieldCipher = request.app.state.field_cipher
    return cipher


Cipher = Annotated[FieldCipher, Depends(_cipher)]


async def _claim(writer: writes.Writer, request: Request) -> None:
    raw_key = request.headers[idempotency.HEADER].strip()
    ctx = writer.auth.ctx
    scope = ("M60", ctx.tenant.tenant_id, ctx.user_id, request.url.path, raw_key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    scoped = Request({**request.scope, "headers": headers}, receive)
    await idempotency.claim(ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M60")


@router.post("/visitor-passes", status_code=201)
async def create_visitor_pass(writer: Manager, request: Request, cipher: Cipher) -> VisitorPassOut:
    await _claim(writer, request)
    data = _parse(VisitorPassCreateIn, await request.body())
    row = await writes.create_pass(writer, data)
    return await service.pass_out(row, cipher)


@router.post("/visitor-passes/{pass_id}/check-in")
async def check_in_visitor_pass(writer: Manager, request: Request, cipher: Cipher, pass_id: str) -> VisitorPassOut:
    row = await writer.lock(VisitorPass, pass_id)
    await _claim(writer, request)
    data = _parse(VisitorCheckInIn, await request.body())
    await writes.check_in_pass(writer, row, data)
    return await service.pass_out(row, cipher)


@router.post("/visitor-passes/{pass_id}/check-out")
async def check_out_visitor_pass(writer: Manager, request: Request, cipher: Cipher, pass_id: str) -> VisitorPassOut:
    row = await writer.lock(VisitorPass, pass_id)
    await _claim(writer, request)
    await writes.check_out_pass(writer, row)
    return await service.pass_out(row, cipher)


@router.post("/visitor-passes/{pass_id}/deny")
async def deny_visitor_pass(writer: Manager, request: Request, cipher: Cipher, pass_id: str) -> VisitorPassOut:
    row = await writer.lock(VisitorPass, pass_id)
    await _claim(writer, request)
    data = _parse(VisitorDenyIn, await request.body())
    await writes.deny_pass(writer, row, data, cipher)
    return await service.pass_out(row, cipher)


@router.post("/visitor-passes/{pass_id}/cancel")
async def cancel_visitor_pass(writer: Manager, request: Request, cipher: Cipher, pass_id: str) -> VisitorPassOut:
    row = await writer.lock(VisitorPass, pass_id)
    await _claim(writer, request)
    await writes.cancel_pass(writer, row)
    return await service.pass_out(row, cipher)


@router.post("/gate-log", status_code=201, responses={200: {"model": GateLogEntryOut}})
async def record_gate_entry(writer: Recorder, request: Request, response: Response) -> GateLogEntryOut:
    data = _parse(GateLogEntryIn, await request.body())
    row, created = await writes.record_gate_entry(writer, data)
    if created:
        await gate.apply(writer.auth, row)
    else:
        response.status_code = 200
    return service.gate_entry_out(row)


@router.post("/gate-restrictions", status_code=201)
async def create_gate_restriction(writer: Manager, request: Request, cipher: Cipher) -> GateRestrictionOut:
    await _claim(writer, request)
    data = _parse(GateRestrictionCreateIn, await request.body())
    row = await writes.create_restriction(writer, data, cipher)
    return await service.restriction_out(row, cipher)


@router.post("/gate-restrictions/{restriction_id}/end")
async def end_gate_restriction(
    writer: Manager, request: Request, cipher: Cipher, restriction_id: str
) -> GateRestrictionOut:
    row = await writer.lock(GateRestriction, restriction_id)
    await _claim(writer, request)
    data = _parse(GateRestrictionEndIn, await request.body())
    await writes.end_restriction(writer, row, data)
    return await service.restriction_out(row, cipher)
