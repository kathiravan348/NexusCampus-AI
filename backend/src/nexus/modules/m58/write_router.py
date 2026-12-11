"""Authorize M58 writes before claiming replay keys or validating inputs."""

import re
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import date
from hashlib import sha256
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BeforeValidator, ConfigDict, Field, ValidationError, field_validator
from pydantic.alias_generators import to_camel
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import guard_of, require
from nexus.core.schemas import Contract
from nexus.core.validation import is_currency
from nexus.modules.m47.service import forbidden, own_active_staff, require_key
from nexus.modules.m58 import writes
from nexus.modules.m58.models import _WHITESPACE, SAFE_INT, ProcurementQuoteComparison
from nexus.modules.m58.schemas import ProcurementQuoteComparisonOut, PurchaseRequisitionOut, VendorQuoteOut
from nexus.modules.m58.service import MANAGE

router = APIRouter(prefix="/api/v1", tags=["m58"])
_CREATE = "m58.requisition.create"
_HEADER = idempotency.HEADER.lower().encode()
_TRIM = "".join(chr(int(code, 16)) for code in re.findall(r"\\([0-9A-F]{4})", _WHITESPACE))


def _trim(value: object) -> object:
    return value.strip(_TRIM) if isinstance(value, str) else value


def _json_int(value: object) -> object:
    # An integral JSON number such as 1.0 is an integer in the TypeScript contract.
    return int(value) if isinstance(value, float) and value.is_integer() else value


type RecordId = Annotated[str, Field(min_length=1, max_length=128, pattern=r"^[^\x00]+$")]
type LineNumber = Annotated[int, Field(ge=1, le=50), BeforeValidator(_json_int)]
type Money = Annotated[int, Field(ge=0, le=SAFE_INT), BeforeValidator(_json_int)]
type Note = Annotated[str, Field(min_length=1, max_length=500, pattern=r"^[^\x00]+$"), BeforeValidator(_trim)]


class WriteInput(Contract):
    model_config = ConfigDict(strict=True, populate_by_name=False, hide_input_in_errors=True)


class ProcurementLineIn(WriteInput):
    line_no: LineNumber


class RequisitionLineIn(ProcurementLineIn):
    stock_item_id: RecordId | None
    description: Annotated[str, Field(min_length=1, max_length=300, pattern=r"^[^\x00]+$"), BeforeValidator(_trim)]
    quantity: Annotated[int, Field(ge=1, le=100_000), BeforeValidator(_json_int)]
    estimated_unit_cost: Money


class QuoteLineIn(ProcurementLineIn):
    unit_price: Money
    lead_time_days: Annotated[int, Field(ge=0, le=365), BeforeValidator(_json_int)] | None


def _unique_lines(lines: list[RequisitionLineIn] | list[QuoteLineIn]) -> None:
    if len({line.line_no for line in lines}) != len(lines):
        raise writes.invalid("lines")


class RequisitionIn(WriteInput):
    purpose: Note
    currency: str
    lines: Annotated[list[RequisitionLineIn], Field(min_length=1, max_length=50)]

    @field_validator("currency")
    @classmethod
    def check_currency(cls, value: str) -> str:
        if not is_currency(value):
            raise ValueError("Invalid currency")
        return value


class StatusIn(WriteInput):
    status: Literal["submitted", "cancelled"]


class RequisitionDecisionIn(WriteInput):
    decision: Literal["approved", "rejected"]
    note: Note | None = None


class VendorQuoteIn(WriteInput):
    requisition_id: RecordId
    vendor_id: RecordId
    quote_ref: Annotated[str, Field(min_length=1, max_length=60, pattern=r"^[^\x00]+$"), BeforeValidator(_trim)]
    valid_until: date
    lines: Annotated[list[QuoteLineIn], Field(min_length=1, max_length=50)]


class ComparisonDecisionIn(WriteInput):
    decision: Literal["accepted", "overridden", "rejected"]
    chosen_quote_id: RecordId | None = None


def _guard(*, requester: bool = False) -> Callable[..., AsyncIterator[writes.Writer]]:
    guard = require(None if requester else MANAGE, "M58")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[writes.Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                if not (auth.grants.has(MANAGE) or (requester and auth.grants.has(_CREATE))):
                    raise forbidden()
                staff_id = await own_active_staff(auth)
                require_key(request.headers.get(idempotency.HEADER))
                yield writes.Writer(auth, staff_id)
        except SQLAlchemyError:
            # Statement parameters can contain purchasing text.
            raise ApiError(500, "internal", "Could not save the procurement record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manage = Annotated[writes.Writer, Depends(_guard(), scope="function")]
Requester = Annotated[writes.Writer, Depends(_guard(requester=True), scope="function")]


async def _parse[Input: WriteInput](schema: type[Input], request: Request) -> Input:
    body = await request.body()
    try:
        return schema.model_validate_json(body or b"null")
    except ValidationError as error:
        paths = []
        for issue in error.errors(include_input=False):
            loc = issue["loc"][:-1] if issue["type"] == "extra_forbidden" else issue["loc"]
            paths.append(".".join(to_camel(part) if isinstance(part, str) else str(part) for part in loc) or "body")
        raise writes.invalid(*dict.fromkeys(paths)) from None


async def _claim(writer: writes.Writer, request: Request) -> None:
    raw_key = idempotency.check_key(request.headers[idempotency.HEADER].strip())
    ctx = writer.auth.ctx
    # Core replay keys are tenant-wide. Each M58 viewer and path gets an independent key.
    scope = ("M58", ctx.tenant.tenant_id, ctx.user_id, request.url.path, raw_key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    await idempotency.claim(
        ctx.db, Request({**request.scope, "headers": headers}, receive), ctx.tenant.tenant_id, ctx.user_id, module="M58"
    )


@router.post("/purchase-requisitions", status_code=201)
async def create(writer: Requester, request: Request) -> PurchaseRequisitionOut:
    await _claim(writer, request)
    data = await _parse(RequisitionIn, request)
    _unique_lines(data.lines)
    return await writes.create_requisition(writer, data)


@router.post("/purchase-requisitions/{requisition_id}/status")
async def status(writer: Requester, request: Request, requisition_id: str) -> PurchaseRequisitionOut:
    await writer.requisition(requisition_id)
    await _claim(writer, request)
    data = await _parse(StatusIn, request)
    return await writes.set_status(writer, await writer.requisition(requisition_id, lock=True), data)


@router.post("/purchase-requisitions/{requisition_id}/decision")
async def requisition_decision(writer: Manage, request: Request, requisition_id: str) -> PurchaseRequisitionOut:
    await writer.requisition(requisition_id)
    await _claim(writer, request)
    data = await _parse(RequisitionDecisionIn, request)
    if data.decision == "rejected" and data.note is None:
        raise writes.invalid("note")
    return await writes.decide_requisition(writer, await writer.requisition(requisition_id, lock=True), data)


@router.post("/vendor-quotes", status_code=201)
async def quote(writer: Manage, request: Request) -> VendorQuoteOut:
    await _claim(writer, request)
    data = await _parse(VendorQuoteIn, request)
    _unique_lines(data.lines)
    return await writes.record_quote(writer, data)


@router.post("/procurement-quote-comparisons/{comparison_id}/decision")
async def comparison_decision(writer: Manage, request: Request, comparison_id: str) -> ProcurementQuoteComparisonOut:
    await writer.row(ProcurementQuoteComparison, comparison_id)
    await _claim(writer, request)
    data = await _parse(ComparisonDecisionIn, request)
    if (data.chosen_quote_id is not None) != (data.decision == "overridden"):
        raise writes.invalid("chosenQuoteId")
    row = await writer.row(ProcurementQuoteComparison, comparison_id, lock=True)
    return await writes.decide_comparison(writer, row, data)
