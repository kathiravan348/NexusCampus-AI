"""Authorize booking writes before claiming a replay key or parsing the body."""

import re
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from hashlib import sha256
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BeforeValidator, ConfigDict, Field, ValidationError
from pydantic.alias_generators import to_camel
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import guard_of, require
from nexus.core.schemas import Contract
from nexus.modules.m47.service import forbidden, own_active_staff, require_key
from nexus.modules.m59 import writes
from nexus.modules.m59.models import _WHITESPACE
from nexus.modules.m59.schemas import FacilityBookingOut
from nexus.modules.m59.service import MANAGE

router = APIRouter(prefix="/api/v1", tags=["m59"])
_CREATE = "m59.booking.create"
_HEADER = idempotency.HEADER.lower().encode()
_TRIM = "".join(chr(int(code, 16)) for code in re.findall(r"\\([0-9A-F]{4})", _WHITESPACE))
_UTC_INSTANT = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]+)?)?Z")


def _trim(value: object) -> object:
    return value.strip(_TRIM) if isinstance(value, str) else value


def _json_int(value: object) -> object:
    return int(value) if isinstance(value, float) and value.is_integer() else value


def _utc_instant(value: object) -> datetime:
    if not isinstance(value, str) or not _UTC_INSTANT.fullmatch(value):
        raise ValueError("Expected a UTC instant")
    fraction = value.partition(".")[2].removesuffix("Z")
    if fraction[6:].strip("0"):
        raise ValueError("Expected a timestamp representable at microsecond precision")
    return datetime.fromisoformat(value)


type Instant = Annotated[datetime, BeforeValidator(_utc_instant)]


class WriteInput(Contract):
    model_config = ConfigDict(strict=True, populate_by_name=False, hide_input_in_errors=True)


class BookingIn(WriteInput):
    room_id: Annotated[str, Field(min_length=1, max_length=128, pattern=r"^[^\x00]+$")]
    purpose: Annotated[str, Field(min_length=1, max_length=200, pattern=r"^[^\x00]+$"), BeforeValidator(_trim)]
    starts_at: Instant
    ends_at: Instant
    attendees: Annotated[int, Field(ge=1, le=5000), BeforeValidator(_json_int)] | None


class BookingDecisionIn(WriteInput):
    decision: Literal["confirmed", "rejected"]
    rejection_note: (
        Annotated[str, Field(min_length=1, max_length=300, pattern=r"^[^\x00]+$"), BeforeValidator(_trim)] | None
    ) = None


class CancelIn(WriteInput):
    pass


def _guard(*, booker: bool = False) -> Callable[..., AsyncIterator[writes.Writer]]:
    guard = require(None if booker else MANAGE, "M59")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[writes.Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                if not (auth.grants.has(MANAGE) or (booker and auth.grants.has(_CREATE))):
                    raise forbidden()
                staff_id = await own_active_staff(auth)
                require_key(request.headers.get(idempotency.HEADER))
                yield writes.Writer(auth, staff_id)
        except SQLAlchemyError:
            # Statement parameters may contain facility notes.
            raise ApiError(500, "internal", "Could not save the booking.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manage = Annotated[writes.Writer, Depends(_guard(), scope="function")]
Booker = Annotated[writes.Writer, Depends(_guard(booker=True), scope="function")]


async def _parse[Input: WriteInput](schema: type[Input], request: Request) -> Input:
    body = await request.body()
    try:
        return schema.model_validate_json(body or b"{}")
    except ValidationError as error:
        paths = []
        for issue in error.errors(include_input=False):
            loc = issue["loc"][:-1] if issue["type"] == "extra_forbidden" else issue["loc"]
            paths.append(".".join(to_camel(part) if isinstance(part, str) else str(part) for part in loc) or "body")
        raise writes.invalid(*dict.fromkeys(paths)) from None


async def _claim(writer: writes.Writer, request: Request) -> None:
    raw_key = idempotency.check_key(request.headers[idempotency.HEADER].strip())
    ctx = writer.auth.ctx
    scope = ("M59", ctx.tenant.tenant_id, ctx.user_id, request.url.path, raw_key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    await idempotency.claim(
        ctx.db, Request({**request.scope, "headers": headers}, receive), ctx.tenant.tenant_id, ctx.user_id, module="M59"
    )


@router.post("/facility-bookings", status_code=201)
async def request_booking(writer: Booker, request: Request) -> FacilityBookingOut:
    await _claim(writer, request)
    data = await _parse(BookingIn, request)
    if not timedelta(0) < data.ends_at - data.starts_at <= timedelta(days=14):
        raise writes.invalid("endsAt")
    return await writes.request_booking(writer, data)


@router.post("/facility-bookings/{booking_id}/decision")
async def decide_booking(writer: Manage, request: Request, booking_id: str) -> FacilityBookingOut:
    await writer.booking(booking_id)
    await _claim(writer, request)
    data = await _parse(BookingDecisionIn, request)
    if (data.rejection_note is not None) != (data.decision == "rejected"):
        raise writes.invalid("rejectionNote")
    return await writes.decide_booking(writer, await writer.booking(booking_id, lock=True), data)


@router.post("/facility-bookings/{booking_id}/cancel")
async def cancel_booking(writer: Booker, request: Request, booking_id: str) -> FacilityBookingOut:
    await writer.booking(booking_id)
    await _claim(writer, request)
    await _parse(CancelIn, request)
    return await writes.cancel_booking(writer, await writer.booking(booking_id, lock=True))
