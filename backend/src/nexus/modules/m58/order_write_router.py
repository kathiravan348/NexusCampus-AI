"""Authorize and validate the five online M58 order writes."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BeforeValidator, Field
from sqlalchemy.exc import SQLAlchemyError

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import guard_of, require
from nexus.modules.m47.service import forbidden, own_active_staff, require_key
from nexus.modules.m57.write_router import CalendarDate, Instant
from nexus.modules.m58 import order_writes
from nexus.modules.m58.models import PurchaseOrder, VendorInvoice
from nexus.modules.m58.schemas import GoodsReceiptOut, PurchaseOrderOut, VendorInvoiceOut
from nexus.modules.m58.service import INVOICE_MATCH, MANAGE
from nexus.modules.m58.write_router import (
    Manage,
    Money,
    ProcurementLineIn,
    RecordId,
    WriteInput,
    _claim,
    _json_int,
    _parse,
    _trim,
)
from nexus.modules.m58.writes import Writer, invalid

router = APIRouter(prefix="/api/v1", tags=["m58"])

type Note = Annotated[str, Field(min_length=1, max_length=300, pattern=r"^[^\x00]+$"), BeforeValidator(_trim)]
type Quantity = Annotated[int, Field(ge=0, le=100_000), BeforeValidator(_json_int)]


class OrderIn(WriteInput):
    requisition_id: RecordId
    vendor_quote_id: RecordId


class OrderStatusIn(WriteInput):
    status: Literal["issued", "cancelled"]
    cancel_reason: Note | None = None


class ReceiptLineIn(ProcurementLineIn):
    received_quantity: Quantity
    accepted_quantity: Money
    rejection_note: Note | None


class ReceiptIn(WriteInput):
    purchase_order_id: RecordId
    store_id: RecordId
    received_at: Instant
    lines: Annotated[list[ReceiptLineIn], Field(min_length=1, max_length=50)]


class InvoiceLineIn(ProcurementLineIn):
    quantity: Quantity
    unit_price: Money


class InvoiceIn(WriteInput):
    purchase_order_id: RecordId
    invoice_number: Annotated[str, Field(min_length=1, max_length=60, pattern=r"^[^\x00]+$"), BeforeValidator(_trim)]
    invoice_date: CalendarDate
    due_date: CalendarDate
    tax_amount: Money
    lines: Annotated[list[InvoiceLineIn], Field(min_length=1, max_length=50)]


class InvoiceDecisionIn(WriteInput):
    decision: Literal["approved", "rejected"]
    rejection_note: Note | None = None


_invoice_guard = require(None, "M58")
_invoice_transaction = asynccontextmanager(_invoice_guard)


async def _invoice_writer(request: Request) -> AsyncIterator[Writer]:
    header = idempotency.HEADER.lower().encode()
    headers = [(name, value) for name, value in request.scope["headers"] if name != header]
    try:
        async with _invoice_transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
            if not (auth.grants.has(MANAGE) or auth.grants.has(INVOICE_MATCH)):
                raise forbidden()
            staff_id = await own_active_staff(auth)
            require_key(request.headers.get(idempotency.HEADER))
            yield Writer(auth, staff_id)
    except SQLAlchemyError:
        raise ApiError(500, "internal", "Could not save the procurement record.") from None


_invoice_writer.__nexus_guard__ = guard_of(_invoice_guard)  # type: ignore[attr-defined]
InvoiceWriter = Annotated[Writer, Depends(_invoice_writer, scope="function")]


def _unique_lines(lines: list[ReceiptLineIn] | list[InvoiceLineIn]) -> None:
    if len({line.line_no for line in lines}) != len(lines):
        raise invalid("lines")


@router.post("/purchase-orders", status_code=201)
async def create(writer: Manage, request: Request) -> PurchaseOrderOut:
    await _claim(writer, request)
    return await order_writes.raise_order(writer, await _parse(OrderIn, request))


@router.post("/purchase-orders/{order_id}/status")
async def status(writer: Manage, request: Request, order_id: str) -> PurchaseOrderOut:
    await writer.row(PurchaseOrder, order_id)
    await _claim(writer, request)
    data = await _parse(OrderStatusIn, request)
    if (data.cancel_reason is not None) != (data.status == "cancelled"):
        raise invalid("cancelReason")
    return await order_writes.set_order_status(writer, await writer.row(PurchaseOrder, order_id, lock=True), data)


@router.post("/goods-receipts", status_code=201)
async def receipt(writer: Manage, request: Request) -> GoodsReceiptOut:
    await _claim(writer, request)
    data = await _parse(ReceiptIn, request)
    _unique_lines(data.lines)
    for index, line in enumerate(data.lines):
        if line.accepted_quantity > line.received_quantity:
            raise invalid(f"lines.{index}.acceptedQuantity")
        if (line.rejection_note is not None) != (line.accepted_quantity < line.received_quantity):
            raise invalid(f"lines.{index}.rejectionNote")
    return await order_writes.record_receipt(writer, data)


@router.post("/vendor-invoices", status_code=201)
async def invoice(writer: InvoiceWriter, request: Request) -> VendorInvoiceOut:
    await _claim(writer, request)
    data = await _parse(InvoiceIn, request)
    _unique_lines(data.lines)
    if data.due_date < data.invoice_date:
        raise invalid("dueDate")
    return await order_writes.record_invoice(writer, data)


@router.post("/vendor-invoices/{invoice_id}/decision")
async def decision(writer: InvoiceWriter, request: Request, invoice_id: str) -> VendorInvoiceOut:
    await writer.row(VendorInvoice, invoice_id)
    await _claim(writer, request)
    data = await _parse(InvoiceDecisionIn, request)
    if (data.rejection_note is not None) != (data.decision == "rejected"):
        raise invalid("rejectionNote")
    return await order_writes.decide_invoice(writer, await writer.row(VendorInvoice, invoice_id, lock=True), data)
