"""Apply order, receipt and invoice writes atomically under tenant RLS."""

from __future__ import annotations

from collections import Counter
from datetime import UTC, datetime
from typing import TYPE_CHECKING
from uuid import uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import exists, select, text

from nexus.modules.m47.service import conflict
from nexus.modules.m50.writes import timestamp
from nexus.modules.m57.models import InventoryStore, StockItem, StockMovement
from nexus.modules.m57.writes import Writer as InventoryWriter
from nexus.modules.m57.writes import apply_movements
from nexus.modules.m58 import models, schemas
from nexus.modules.m58.models import SAFE_INT, GoodsReceipt, PurchaseOrder, PurchaseThreeWayMatch, VendorInvoice
from nexus.modules.m58.writes import Writer, invalid, next_number

if TYPE_CHECKING:
    from nexus.modules.m58.order_write_router import InvoiceDecisionIn, InvoiceIn, OrderIn, OrderStatusIn, ReceiptIn


async def raise_order(writer: Writer, data: OrderIn) -> schemas.PurchaseOrderOut:
    ctx = writer.auth.ctx
    req = await ctx.db.get(models.PurchaseRequisition, data.requisition_id, with_for_update=True)
    if req is None:
        raise invalid("requisitionId")
    quote = await ctx.db.get(models.VendorQuote, data.vendor_quote_id)
    if quote is None or quote.requisition_id != req.id:
        raise invalid("vendorQuoteId")
    vendor = await ctx.db.get(models.Vendor, quote.vendor_id)
    institution = await writer.institution()
    today = datetime.now(UTC).astimezone(ZoneInfo(institution.time_zone)).date()
    if req.status != "approved" or quote.valid_until < today or vendor is None or vendor.status != "active":
        raise conflict()
    existing = exists().where(PurchaseOrder.requisition_id == req.id, PurchaseOrder.status != "cancelled")
    if await ctx.db.scalar(select(existing)):
        raise conflict()
    comparison_row = models.ProcurementQuoteComparison
    comparisons = await ctx.db.scalars(
        select(comparison_row).where(comparison_row.requisition_id == req.id, comparison_row.decision != "rejected")
    )
    if any(
        comparison.decision == "pending"
        or (comparison.recommended_quote_id if comparison.decision == "accepted" else comparison.chosen_quote_id)
        != quote.id
        for comparison in comparisons
    ):
        raise conflict()

    quoted = schemas.VendorQuoteOut.model_validate(quote, from_attributes=True)
    prices = {line.line_no: line.unit_price for line in quoted.lines}
    lines = []
    for line in schemas.PurchaseRequisitionOut.model_validate(req, from_attributes=True).lines:
        if line.line_no not in prices:
            raise invalid("vendorQuoteId")
        lines.append(
            schemas.PurchaseOrderLineOut(
                **line.model_dump(exclude={"estimated_unit_cost"}), unit_price=prices[line.line_no]
            )
        )
    total = sum(line.quantity * line.unit_price for line in lines)
    if total > SAFE_INT:
        raise invalid("vendorQuoteId")
    at = datetime.now(UTC)
    row = PurchaseOrder(
        id=str(uuid4()),
        tenant_id=ctx.tenant.tenant_id,
        institution_id=req.institution_id,
        number=await next_number(writer, PurchaseOrder, "PO-", "m58.order:"),
        requisition_id=req.id,
        vendor_id=vendor.id,
        vendor_quote_id=quote.id,
        currency=req.currency,
        status="draft",
        lines=[line.model_dump(by_alias=True) for line in lines],
        total_amount=total,
        created_at=at,
        updated_at=at,
    )
    ctx.db.add(row)
    await writer.audit(
        "purchaseOrder", "created", row.id, "requisitionId", "vendorQuoteId", "number", "lines", "status"
    )
    return schemas.PurchaseOrderOut.model_validate(row, from_attributes=True)


async def set_order_status(writer: Writer, row: PurchaseOrder, data: OrderStatusIn) -> schemas.PurchaseOrderOut:
    at = timestamp(row.updated_at, row.issued_at)
    fields = ["status", "updatedAt"]
    if data.status == "issued":
        if row.status != "draft":
            raise conflict()
        row.issued_at, row.issued_by_staff_profile_id = at, writer.staff_id
        fields.extend(("issuedAt", "issuedByStaffProfileId"))
    else:
        has_receipt = exists().where(GoodsReceipt.purchase_order_id == row.id)
        if row.status not in {"draft", "issued"} or await writer.auth.ctx.db.scalar(select(has_receipt)):
            raise conflict()
        row.cancel_reason = data.cancel_reason
        fields.append("cancelReason")
    row.status, row.updated_at = data.status, at
    await writer.audit("purchaseOrder", data.status, row.id, *fields)
    return schemas.PurchaseOrderOut.model_validate(row, from_attributes=True)


async def _order_for_input(writer: Writer, order_id: str) -> PurchaseOrder:
    # Both receipts and invoices take this lock before reading accepted quantities.
    row = await writer.auth.ctx.db.get(PurchaseOrder, order_id, with_for_update=True)
    if row is None:
        raise invalid("purchaseOrderId")
    return row


async def _accepted_quantities(writer: Writer, order_id: str) -> Counter[int]:
    stmt = select(GoodsReceipt.lines).where(GoodsReceipt.purchase_order_id == order_id)
    accepted: Counter[int] = Counter()
    for receipt in await writer.auth.ctx.db.scalars(stmt):
        for value in receipt:
            line = schemas.GoodsReceiptLineOut.model_validate(value)
            accepted[line.line_no] += line.accepted_quantity
    return accepted


async def record_receipt(writer: Writer, data: ReceiptIn) -> schemas.GoodsReceiptOut:
    ctx = writer.auth.ctx
    order = await _order_for_input(writer, data.purchase_order_id)
    store = await ctx.db.get(InventoryStore, data.store_id)
    if store is None or not store.active:
        raise invalid("storeId")
    if order.status not in {"issued", "partially_received"}:
        raise conflict()
    at = datetime.now(UTC)
    if data.received_at > at:
        raise invalid("receivedAt")
    order_out = schemas.PurchaseOrderOut.model_validate(order, from_attributes=True)
    order_lines = {line.line_no: line for line in order_out.lines}
    accepted = await _accepted_quantities(writer, order.id)
    movements = []
    for index, line in enumerate(data.lines):
        ordered = order_lines.get(line.line_no)
        if ordered is None:
            raise invalid(f"lines.{index}.lineNo")
        accepted[line.line_no] += line.accepted_quantity
        if accepted[line.line_no] > ordered.quantity:
            raise conflict()
        if ordered.stock_item_id is None:
            continue
        if await ctx.db.get(StockItem, ordered.stock_item_id) is None:
            raise conflict()
        if line.accepted_quantity:
            movements.append(
                StockMovement(
                    id=str(uuid4()),
                    client_id=uuid4(),
                    tenant_id=ctx.tenant.tenant_id,
                    store_id=store.id,
                    stock_item_id=ordered.stock_item_id,
                    kind="receipt",
                    quantity=line.accepted_quantity,
                    reason=order.number,
                    recorded_by_staff_profile_id=writer.staff_id,
                    occurred_at=data.received_at,
                    created_at=at,
                )
            )
    ctx.db.add_all(movements)
    await apply_movements(InventoryWriter(writer.auth, writer.staff_id), movements)
    complete = all(accepted[line.line_no] == line.quantity for line in order_out.lines)
    order.status = "received" if complete else "partially_received"
    order.updated_at = max(order.updated_at, at)
    row = GoodsReceipt(
        id=str(uuid4()),
        tenant_id=ctx.tenant.tenant_id,
        purchase_order_id=order.id,
        store_id=store.id,
        received_by_staff_profile_id=writer.staff_id,
        received_at=data.received_at,
        created_at=at,
        lines=[line.model_dump(by_alias=True) for line in data.lines],
    )
    ctx.db.add(row)
    await writer.audit(
        "goodsReceipt", "recorded", row.id, "purchaseOrderId", "storeId", "lines", "receivedAt", "stockLevels"
    )
    return schemas.GoodsReceiptOut.model_validate(row, from_attributes=True)


def _compute_match(
    order: schemas.PurchaseOrderOut, accepted: Counter[int], data: InvoiceIn, invoice_id: str, at: datetime
) -> PurchaseThreeWayMatch:
    invoiced = {line.line_no: line for line in data.lines}
    if invoiced.keys() != {line.line_no for line in order.lines}:
        raise invalid("lines")
    lines = []
    invoiced_amount = received_amount = 0
    price_mismatch = False
    for ordered in order.lines:
        line = invoiced[ordered.line_no]
        quantity = accepted[ordered.line_no]
        invoiced_amount += line.quantity * line.unit_price
        received_amount += quantity * ordered.unit_price
        price_mismatch |= line.unit_price != ordered.unit_price
        lines.append(
            schemas.PurchaseThreeWayMatchLineOut(
                line_no=line.line_no,
                ordered_quantity=ordered.quantity,
                accepted_quantity=quantity,
                invoiced_quantity=line.quantity,
            )
        )
    if max(invoiced_amount, received_amount) > SAFE_INT:
        raise invalid("lines")
    quantity_mismatch = any(
        not line.ordered_quantity == line.accepted_quantity == line.invoiced_quantity for line in lines
    )
    result = "quantity_mismatch" if quantity_mismatch else "price_mismatch" if price_mismatch else "match"
    return PurchaseThreeWayMatch(
        tenant_id=order.tenant_id,
        vendor_invoice_id=invoice_id,
        purchase_order_id=order.id,
        currency=order.currency,
        ordered_amount=order.total_amount,
        received_amount=received_amount,
        invoiced_amount=invoiced_amount,
        lines=[line.model_dump(by_alias=True) for line in lines],
        result=result,
        computed_at=at,
    )


async def record_invoice(writer: Writer, data: InvoiceIn) -> schemas.VendorInvoiceOut:
    ctx = writer.auth.ctx
    order = await _order_for_input(writer, data.purchase_order_id)
    if order.status not in {"issued", "partially_received", "received"}:
        raise conflict()
    await ctx.db.execute(
        text("SELECT pg_advisory_xact_lock(hashtext(:key))"),
        {"key": f"m58.invoice:{ctx.tenant.tenant_id}:{order.vendor_id}"},
    )
    duplicate = exists().where(
        VendorInvoice.vendor_id == order.vendor_id, VendorInvoice.invoice_number == data.invoice_number
    )
    if await ctx.db.scalar(select(duplicate)):
        raise conflict()
    at = timestamp(order.updated_at)
    order_out = schemas.PurchaseOrderOut.model_validate(order, from_attributes=True)
    match = _compute_match(order_out, await _accepted_quantities(writer, order.id), data, str(uuid4()), at)
    total = match.invoiced_amount + data.tax_amount
    if total > SAFE_INT:
        raise invalid("taxAmount")
    row = VendorInvoice(
        id=match.vendor_invoice_id,
        tenant_id=ctx.tenant.tenant_id,
        vendor_id=order.vendor_id,
        purchase_order_id=order.id,
        invoice_number=data.invoice_number,
        invoice_date=data.invoice_date,
        due_date=data.due_date,
        currency=order.currency,
        subtotal_amount=match.invoiced_amount,
        tax_amount=data.tax_amount,
        total_amount=total,
        status="matched" if match.result == "match" else "mismatch",
        created_at=at,
        updated_at=at,
    )
    ctx.db.add(row)
    await ctx.db.flush()
    ctx.db.add(match)
    await writer.audit("vendorInvoice", "recorded", row.id, "purchaseOrderId", "status", "threeWayMatch")
    return schemas.VendorInvoiceOut.model_validate(row, from_attributes=True)


async def decide_invoice(writer: Writer, row: VendorInvoice, data: InvoiceDecisionIn) -> schemas.VendorInvoiceOut:
    at = timestamp(row.updated_at, row.approved_at)
    fields = ["status", "updatedAt"]
    if data.decision == "approved":
        ctx = writer.auth.ctx
        match = await ctx.db.get(PurchaseThreeWayMatch, (ctx.tenant.tenant_id, row.id))
        if (
            row.status != "matched"
            or match is None
            or match.result != "match"
            or match.purchase_order_id != row.purchase_order_id
        ):
            raise conflict()
        row.approved_at, row.approved_by_staff_profile_id = at, writer.staff_id
        fields.extend(("approvedAt", "approvedByStaffProfileId"))
    else:
        if row.status not in {"received", "matched", "mismatch"}:
            raise conflict()
        row.rejection_note = data.rejection_note
        fields.append("rejectionNote")
    row.status, row.updated_at = data.decision, at
    await writer.audit("vendorInvoice", data.decision, row.id, *fields)
    return schemas.VendorInvoiceOut.model_validate(row, from_attributes=True)
