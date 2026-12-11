"""Apply tenant-scoped requisition, quote and comparison writes."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING
from uuid import uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m50.writes import timestamp
from nexus.modules.m57.models import StockItem
from nexus.modules.m58.models import (
    SAFE_INT,
    ProcurementQuoteComparison,
    PurchaseOrder,
    PurchaseRequisition,
    Vendor,
    VendorQuote,
)
from nexus.modules.m58.schemas import ProcurementQuoteComparisonOut, PurchaseRequisitionOut, VendorQuoteOut
from nexus.modules.m58.service import MANAGE

if TYPE_CHECKING:
    from nexus.modules.m58.write_router import (
        ComparisonDecisionIn,
        RequisitionDecisionIn,
        RequisitionIn,
        StatusIn,
        VendorQuoteIn,
    )


def invalid(*paths: str) -> ApiError:
    return ApiError(
        422,
        "invalid_request",
        "The request is not valid.",
        [ApiErrorDetail(path=path, message="Invalid procurement field") for path in paths],
    )


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    staff_id: str

    async def row[Row](self, model: type[Row], row_id: str, *, lock: bool = False) -> Row:
        if "\x00" in row_id:
            raise not_found()
        row = await self.auth.ctx.db.get(model, row_id, with_for_update=lock, populate_existing=lock)
        if row is None:
            raise not_found()
        return row

    async def requisition(self, row_id: str, *, lock: bool = False) -> PurchaseRequisition:
        row = await self.row(PurchaseRequisition, row_id, lock=lock)
        if row.requested_by_staff_profile_id != self.staff_id and not self.auth.grants.has(MANAGE):
            raise not_found()
        return row

    async def institution(self) -> Institution:
        row = await self.auth.ctx.db.scalar(select(Institution).order_by(Institution.id).limit(1))
        if row is None:
            raise not_found()
        return row

    async def audit(self, target: str, action: str, row_id: str, *fields: str) -> None:
        ctx = self.auth.ctx
        await ctx.db.flush()
        await record_audit(
            ctx.db,
            ctx.tenant,
            AuditInput(
                action=f"m58.{target}.{action}",
                actor_kind="user",
                actor_id=ctx.user_id,
                target_type=target,
                target_id=row_id,
                changes=changes(*fields),
            ),
        )


async def next_number(
    writer: Writer, model: type[PurchaseRequisition] | type[PurchaseOrder], default_prefix: str, lock_prefix: str
) -> str:
    ctx = writer.auth.ctx
    await ctx.db.execute(
        text("SELECT pg_advisory_xact_lock(hashtext(:key))"),
        {"key": f"{lock_prefix}{ctx.tenant.tenant_id}"},
    )
    numbers = list(await ctx.db.scalars(select(model.number).order_by(model.created_at, model.id)))
    prefix = next(
        (
            re.sub(r"[0-9]+$", "", number)
            for number in numbers
            if number.startswith(default_prefix) and re.search(r"-[0-9]+$", number)
        ),
        default_prefix,
    )
    used = set(numbers)
    for sequence in range(1, 1000):
        number = f"{prefix}{sequence:03d}"
        if number not in used:
            if len(number) > 30:
                raise conflict()
            return number
    raise conflict()


async def create_requisition(writer: Writer, data: RequisitionIn) -> PurchaseRequisitionOut:
    institution = await writer.institution()
    ctx = writer.auth.ctx
    item_ids = {line.stock_item_id for line in data.lines if line.stock_item_id is not None}
    found = set(await ctx.db.scalars(select(StockItem.id).where(StockItem.id.in_(item_ids)))) if item_ids else set()
    for index, line in enumerate(data.lines):
        if line.stock_item_id is not None and line.stock_item_id not in found:
            raise invalid(f"lines.{index}.stockItemId")
    number = await next_number(writer, PurchaseRequisition, "PR-", "m58.requisition:")
    at = datetime.now(UTC)
    statement = insert(PurchaseRequisition).values(
        id=str(uuid4()),
        tenant_id=ctx.tenant.tenant_id,
        institution_id=institution.id,
        number=number,
        requested_by_staff_profile_id=writer.staff_id,
        purpose=data.purpose,
        currency=data.currency,
        status="draft",
        lines=[line.model_dump(by_alias=True) for line in data.lines],
        created_at=at,
        updated_at=at,
    )
    row = await ctx.db.scalar(
        statement.on_conflict_do_nothing(constraint="uq_purchase_requisitions_tenant_number").returning(
            PurchaseRequisition
        )
    )
    if row is None:
        raise conflict()
    await writer.audit("purchaseRequisition", "created", row.id, "purpose", "currency", "lines", "number", "status")
    return PurchaseRequisitionOut.model_validate(row, from_attributes=True)


async def set_status(writer: Writer, row: PurchaseRequisition, data: StatusIn) -> PurchaseRequisitionOut:
    allowed = {"submitted": {"draft"}, "cancelled": {"draft", "submitted"}}
    if data.status == "submitted" and row.requested_by_staff_profile_id != writer.staff_id:
        raise forbidden()
    if row.status not in allowed[data.status]:
        raise conflict()
    at = timestamp(row.updated_at, row.submitted_at)
    row.status, row.updated_at = data.status, at
    fields = ["status", "updatedAt"]
    if row.submitted_at is None:
        row.submitted_at = at
        fields.append("submittedAt")
    await writer.audit("purchaseRequisition", data.status, row.id, *fields)
    return PurchaseRequisitionOut.model_validate(row, from_attributes=True)


async def decide_requisition(
    writer: Writer, row: PurchaseRequisition, data: RequisitionDecisionIn
) -> PurchaseRequisitionOut:
    ctx = writer.auth.ctx
    requester = await ctx.db.get(RoleProfile, row.requested_by_staff_profile_id)
    if (
        row.status != "submitted"
        or requester is None
        or requester.kind != "staff"
        or requester.person_id == ctx.person_id
    ):
        raise conflict()
    at = timestamp(row.updated_at, row.submitted_at)
    row.status, row.updated_at, row.decided_at = data.decision, at, at
    row.decided_by_staff_profile_id, row.decision_note = writer.staff_id, data.note
    await writer.audit(
        "purchaseRequisition",
        data.decision,
        row.id,
        "status",
        "decidedAt",
        "updatedAt",
        "decidedByStaffProfileId",
        "decisionNote",
    )
    return PurchaseRequisitionOut.model_validate(row, from_attributes=True)


async def record_quote(writer: Writer, data: VendorQuoteIn) -> VendorQuoteOut:
    ctx = writer.auth.ctx
    requisition = await ctx.db.get(PurchaseRequisition, data.requisition_id)
    if requisition is None:
        raise invalid("requisitionId")
    vendor = await ctx.db.get(Vendor, data.vendor_id)
    if vendor is None:
        raise invalid("vendorId")
    if requisition.status != "approved" or vendor.status != "active":
        raise conflict()
    institution = await writer.institution()
    at = datetime.now(UTC)
    if data.valid_until < at.astimezone(ZoneInfo(institution.time_zone)).date():
        raise invalid("validUntil")
    prices = {line.line_no: line.unit_price for line in data.lines}
    requisition_out = PurchaseRequisitionOut.model_validate(requisition, from_attributes=True)
    quantities = {line.line_no: line.quantity for line in requisition_out.lines}
    if prices.keys() != quantities.keys():
        raise invalid("lines")
    total = sum(price * quantities[line_no] for line_no, price in prices.items())
    if total > SAFE_INT:
        raise invalid("lines")
    row = VendorQuote(
        id=str(uuid4()),
        tenant_id=ctx.tenant.tenant_id,
        requisition_id=requisition.id,
        vendor_id=vendor.id,
        quote_ref=data.quote_ref,
        currency=requisition.currency,
        valid_until=data.valid_until,
        lines=[line.model_dump(by_alias=True) for line in data.lines],
        total_amount=total,
        file_id=None,
        received_at=at,
        created_at=at,
        updated_at=at,
    )
    ctx.db.add(row)
    await writer.audit(
        "vendorQuote", "recorded", row.id, "requisitionId", "vendorId", "quoteRef", "validUntil", "lines", "totalAmount"
    )
    return VendorQuoteOut.model_validate(row, from_attributes=True)


async def decide_comparison(
    writer: Writer, row: ProcurementQuoteComparison, data: ComparisonDecisionIn
) -> ProcurementQuoteComparisonOut:
    if row.decision != "pending":
        raise conflict()
    chosen = data.chosen_quote_id
    if chosen is not None:
        if chosen == row.recommended_quote_id or chosen not in row.ranked_quote_ids:
            raise invalid("chosenQuoteId")
        quote = await writer.auth.ctx.db.get(VendorQuote, chosen)
        if quote is None or quote.requisition_id != row.requisition_id:
            raise invalid("chosenQuoteId")
    row.decision, row.chosen_quote_id = data.decision, chosen
    row.decided_by_staff_profile_id, row.decided_at = writer.staff_id, timestamp(row.created_at)
    await writer.audit(
        "procurementQuoteComparison",
        data.decision,
        row.id,
        "decision",
        "chosenQuoteId",
        "decidedByStaffProfileId",
        "decidedAt",
    )
    return ProcurementQuoteComparisonOut.model_validate(row, from_attributes=True)
