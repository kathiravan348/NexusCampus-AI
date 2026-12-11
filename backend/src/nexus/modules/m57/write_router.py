"""Authorize M57 writes before claiming their replay keys."""

import re
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import date, datetime
from hashlib import sha256
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BeforeValidator, ConfigDict, Field
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message, Receive

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import guard_of, require
from nexus.core.schemas import Contract
from nexus.modules.m47.service import forbidden, own_active_staff, parse, require_key
from nexus.modules.m57 import service, writes
from nexus.modules.m57.audit_models import _WHITESPACE, StockCount, StockReorderSuggestion
from nexus.modules.m57.audit_schemas import StockCountLineOut, StockCountOut, StockReorderSuggestionOut
from nexus.modules.m57.models import Asset
from nexus.modules.m57.schemas import AssetOut, NonNegativeInt, StockMovementOut

router = APIRouter(prefix="/api/v1", tags=["m57"])
_COUNT = "m57.stockcount.record"
_HEADER = idempotency.HEADER.lower().encode()


type RecordId = Annotated[str, Field(min_length=1, max_length=128, pattern=r"^[^\x00]+$")]
type ClientId = Annotated[UUID, BeforeValidator(lambda value: UUID(_matching(value, _UUID, re.IGNORECASE)))]
type CalendarDate = Annotated[
    date, BeforeValidator(lambda value: date.fromisoformat(_matching(value, r"[0-9]{4}-[0-9]{2}-[0-9]{2}")))
]
type Instant = Annotated[datetime, BeforeValidator(lambda value: datetime.fromisoformat(_matching(value, _UTC)))]
type StockNote = Annotated[
    str,
    Field(min_length=1, max_length=300, pattern=r"^[^\x00]+$"),
    BeforeValidator(lambda value: value.strip(_TRIM) if isinstance(value, str) else value),
]
_UUID = (
    r"(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
    r"|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)"
)
_UTC = r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]+)?)?Z"
_TRIM = "".join(chr(int(code, 16)) for code in re.findall(r"\\([0-9A-F]{4})", _WHITESPACE))


def _matching(value: object, pattern: str, flags: int = 0) -> str:
    if not isinstance(value, str) or re.fullmatch(pattern, value, flags) is None:
        raise ValueError("Invalid inventory field")
    return value


def _json_int(value: object) -> object:
    # JSON numbers such as 1.0 and 1e0 are integers in the TypeScript contract.
    return int(value) if isinstance(value, float) and value.is_integer() else value


class WriteInput(Contract):
    model_config = ConfigDict(strict=True, populate_by_name=False, hide_input_in_errors=True)


class MovementIn(WriteInput):
    client_id: ClientId
    store_id: RecordId
    stock_item_id: RecordId
    kind: Literal["receipt", "issue", "transfer_out", "adjustment"]
    quantity: Annotated[int, Field(ge=-1_000_000, le=1_000_000), BeforeValidator(_json_int)]
    counterpart_store_id: RecordId | None
    issued_to_staff_profile_id: RecordId | None
    reason: StockNote | None
    occurred_at: Instant

    def check(self) -> None:
        paths = []
        if self.quantity == 0 or (self.kind != "adjustment" and self.quantity < 0):
            paths.append("quantity")
        if (self.counterpart_store_id is not None) != (self.kind == "transfer_out") or (
            self.counterpart_store_id == self.store_id
        ):
            paths.append("counterpartStoreId")
        if self.issued_to_staff_profile_id is not None and self.kind != "issue":
            paths.append("issuedToStaffProfileId")
        if self.kind == "adjustment" and self.reason is None:
            paths.append("reason")
        if paths:
            raise writes.invalid(*paths)


class CountIn(WriteInput):
    store_id: RecordId
    scheduled_on: CalendarDate


class CountStatusIn(WriteInput):
    status: Literal["counting", "submitted", "approved", "cancelled"]


class CountLineIn(WriteInput):
    client_id: ClientId
    stock_count_id: RecordId
    stock_item_id: RecordId
    counted_quantity: Annotated[NonNegativeInt, BeforeValidator(_json_int)]
    note: StockNote | None
    counted_at: Instant


class ReorderIn(WriteInput):
    decision: Literal["accepted", "edited", "rejected"]
    decided_quantity: Annotated[int, Field(ge=1, le=100_000), BeforeValidator(_json_int)] | None


class AssetStatusIn(WriteInput):
    status: Literal["in_use", "in_store", "under_repair", "disposed", "lost"]
    disposed_on: CalendarDate | None


async def _parse[Input: WriteInput](schema: type[Input], request: Request) -> Input:
    body = await request.body()
    try:
        return parse(schema, body)
    except ApiError as error:
        raise writes.invalid(*(detail.path for detail in error.details or ())) from None


def _guard(*, counter: bool = False) -> Callable[..., AsyncIterator[writes.Writer]]:
    guard = require(None if counter else service.MANAGE, "M57")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[writes.Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                if not (auth.grants.has(service.MANAGE) or (counter and auth.grants.has(_COUNT))):
                    raise forbidden()
                staff_id = await own_active_staff(auth)
                require_key(request.headers.get(idempotency.HEADER))
                yield writes.Writer(auth, staff_id)
        except SQLAlchemyError:
            # Database exceptions can embed statement parameters, including stock notes.
            raise ApiError(500, "internal", "Could not save the inventory record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manage = Annotated[writes.Writer, Depends(_guard(), scope="function")]
Counter = Annotated[writes.Writer, Depends(_guard(counter=True), scope="function")]


def _body_receiver(body: bytes) -> Receive:
    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    return receive


async def _claim(writer: writes.Writer, request: Request) -> None:
    raw_key = idempotency.check_key(request.headers[idempotency.HEADER].strip())
    ctx = writer.auth.ctx
    # Core keys are tenant-wide. Scope the M57 key to the actor and path, as in the mock.
    key = sha256(repr(("M57", ctx.user_id, request.url.path, raw_key)).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    await idempotency.claim(
        ctx.db,
        Request({**request.scope, "headers": headers}, _body_receiver(await request.body())),
        ctx.tenant.tenant_id,
        ctx.user_id,
        module="M57",
    )


@router.post("/stock-movements", status_code=201, responses={200: {"model": StockMovementOut}})
async def movement(writer: Manage, request: Request, response: Response) -> StockMovementOut:
    data = await _parse(MovementIn, request)
    data.check()
    await _claim(writer, request)
    row, created = await writes.record_movement(writer, data)
    if not created:
        response.status_code = 200
    return row


@router.post("/stock-counts", status_code=201)
async def create_count(writer: Manage, request: Request) -> StockCountOut:
    data = await _parse(CountIn, request)
    await _claim(writer, request)
    return await writes.create_count(writer, data)


@router.post("/stock-counts/{count_id}/status")
async def count_status(writer: Counter, request: Request, count_id: str) -> StockCountOut:
    data = await _parse(CountStatusIn, request)
    if data.status in {"approved", "cancelled"} and not writer.auth.grants.has(service.MANAGE):
        raise forbidden()
    await writer.row(StockCount, count_id)
    await _claim(writer, request)
    return await writes.set_count_status(writer, await writer.row(StockCount, count_id, lock=True), data)


@router.post("/stock-count-lines", status_code=201, responses={200: {"model": StockCountLineOut}})
async def count_line(writer: Counter, request: Request, response: Response) -> StockCountLineOut:
    data = await _parse(CountLineIn, request)
    await _claim(writer, request)
    row, created = await writes.record_line(writer, data)
    if not created:
        response.status_code = 200
    return row


@router.post("/stock-reorder-suggestions/{suggestion_id}/decision")
async def reorder(writer: Manage, request: Request, suggestion_id: str) -> StockReorderSuggestionOut:
    data = await _parse(ReorderIn, request)
    if (data.decided_quantity is not None) != (data.decision == "edited"):
        raise writes.invalid("decidedQuantity")
    await writer.row(StockReorderSuggestion, suggestion_id)
    await _claim(writer, request)
    return await writes.decide_reorder(writer, await writer.row(StockReorderSuggestion, suggestion_id, lock=True), data)


@router.post("/assets/{asset_id}/status")
async def asset_status(writer: Manage, request: Request, asset_id: str) -> AssetOut:
    data = await _parse(AssetStatusIn, request)
    if (data.disposed_on is not None) != (data.status == "disposed"):
        raise writes.invalid("disposedOn")
    await writer.row(Asset, asset_id)
    await _claim(writer, request)
    return await writes.set_asset_status(writer, await writer.row(Asset, asset_id, lock=True), data)
