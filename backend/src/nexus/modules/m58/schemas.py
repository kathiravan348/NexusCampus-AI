"""Response shapes for the frozen M58 procurement contract."""

from datetime import date, datetime
from typing import Annotated, Literal, Self

from pydantic import ConfigDict, Field, StringConstraints, field_validator, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m58.models import EMAIL_PATTERN, SAFE_INT

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Name = Annotated[str, StringConstraints(min_length=1, max_length=200, strip_whitespace=True)]
Currency = Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")]
LineNumber = Annotated[int, Field(strict=True, ge=1, le=50)]
Money = Annotated[int, Field(strict=True, ge=0, le=SAFE_INT)]
Reason = Annotated[str, StringConstraints(min_length=1, max_length=300, strip_whitespace=True)]
RequisitionNote = Annotated[str, StringConstraints(min_length=1, max_length=500, strip_whitespace=True)]


class ProcurementRecordOut(Contract):
    model_config = ConfigDict(hide_input_in_errors=True)

    id: Id
    tenant_id: Id
    created_at: datetime


class VendorOut(ProcurementRecordOut):
    name: Name
    code: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9-]{2,20}$")]
    contact_name: Name | None
    contact_email: Annotated[str, StringConstraints(pattern=EMAIL_PATTERN, max_length=254)] | None
    phone: Annotated[str, StringConstraints(max_length=30, strip_whitespace=True)] | None
    tax_id_last4: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9]{4}$")] | None
    bank_account_last4: Annotated[str, StringConstraints(pattern=r"^[0-9]{4}$")] | None
    einvoice_provider_key: Annotated[str, StringConstraints(pattern=r"^[a-z0-9_]{2,40}$")] | None
    external_ref: Annotated[str, StringConstraints(min_length=1, max_length=100, strip_whitespace=True)] | None
    status: Literal["active", "blocked"]
    updated_at: datetime


class ProcurementLineOut(Contract):
    model_config = ConfigDict(hide_input_in_errors=True)

    line_no: LineNumber


class RequisitionLineOut(ProcurementLineOut):
    stock_item_id: Id | None
    description: Reason
    quantity: Annotated[int, Field(strict=True, ge=1, le=100_000)]
    estimated_unit_cost: Money


class VendorQuoteLineOut(ProcurementLineOut):
    unit_price: Money
    lead_time_days: Annotated[int, Field(strict=True, ge=0, le=365)] | None


def _order_lines[Line: ProcurementLineOut](lines: list[Line]) -> list[Line]:
    if len({line.line_no for line in lines}) != len(lines):
        raise ValueError("Line numbers must be unique")
    return sorted(lines, key=lambda line: line.line_no)


class PurchaseRequisitionOut(ProcurementRecordOut):
    institution_id: Id
    number: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9-]{3,30}$")]
    requested_by_staff_profile_id: Id
    purpose: RequisitionNote
    currency: Currency
    status: Literal["draft", "submitted", "approved", "rejected", "cancelled"]
    lines: Annotated[list[RequisitionLineOut], Field(min_length=1, max_length=50)]
    submitted_at: datetime | None
    decided_by_staff_profile_id: Id | None
    decided_at: datetime | None
    decision_note: RequisitionNote | None
    updated_at: datetime

    @field_validator("lines")
    @classmethod
    def order_lines(cls, lines: list[RequisitionLineOut]) -> list[RequisitionLineOut]:
        return _order_lines(lines)


class VendorQuoteOut(ProcurementRecordOut):
    requisition_id: Id
    vendor_id: Id
    quote_ref: Annotated[str, StringConstraints(min_length=1, max_length=60, strip_whitespace=True)]
    currency: Currency
    valid_until: date
    lines: Annotated[list[VendorQuoteLineOut], Field(min_length=1, max_length=50)]
    total_amount: Money
    file_id: Id | None
    received_at: datetime
    updated_at: datetime

    @field_validator("lines")
    @classmethod
    def order_lines(cls, lines: list[VendorQuoteLineOut]) -> list[VendorQuoteLineOut]:
        return _order_lines(lines)


class ProcurementQuoteComparisonOut(ProcurementRecordOut):
    requisition_id: Id
    ai_generated: Literal[True]
    ranked_quote_ids: Annotated[list[Id], Field(min_length=2, max_length=10)]
    recommended_quote_id: Id
    reasons: Annotated[list[Reason], Field(min_length=1, max_length=5)]
    decision: Literal["pending", "accepted", "overridden", "rejected"]
    chosen_quote_id: Id | None
    decided_by_staff_profile_id: Id | None
    decided_at: datetime | None


class PurchaseOrderLineOut(ProcurementLineOut):
    stock_item_id: Id | None
    description: Reason
    quantity: Annotated[int, Field(strict=True, ge=1, le=100_000)]
    unit_price: Money


class PurchaseOrderOut(ProcurementRecordOut):
    institution_id: Id
    number: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9-]{3,30}$")]
    requisition_id: Id
    vendor_id: Id
    vendor_quote_id: Id | None
    currency: Currency
    status: Literal["draft", "issued", "partially_received", "received", "closed", "cancelled"]
    lines: Annotated[list[PurchaseOrderLineOut], Field(min_length=1, max_length=50)]
    total_amount: Money
    issued_by_staff_profile_id: Id | None
    issued_at: datetime | None
    cancel_reason: Reason | None
    updated_at: datetime

    @field_validator("lines")
    @classmethod
    def order_lines(cls, lines: list[PurchaseOrderLineOut]) -> list[PurchaseOrderLineOut]:
        return _order_lines(lines)


class GoodsReceiptLineOut(ProcurementLineOut):
    received_quantity: Annotated[int, Field(strict=True, ge=0, le=100_000)]
    accepted_quantity: Money
    rejection_note: Reason | None

    @model_validator(mode="after")
    def check_quantities(self) -> Self:
        if self.accepted_quantity > self.received_quantity:
            raise ValueError("Accepted quantity exceeds received quantity")
        if (self.rejection_note is not None) != (self.accepted_quantity < self.received_quantity):
            raise ValueError("A rejection note is required exactly when some quantity was rejected")
        return self


class GoodsReceiptOut(ProcurementRecordOut):
    purchase_order_id: Id
    store_id: Id
    received_by_staff_profile_id: Id
    received_at: datetime
    lines: Annotated[list[GoodsReceiptLineOut], Field(min_length=1, max_length=50)]
    delivery_note_file_id: Id | None

    @field_validator("lines")
    @classmethod
    def order_lines(cls, lines: list[GoodsReceiptLineOut]) -> list[GoodsReceiptLineOut]:
        return _order_lines(lines)


class VendorInvoiceOut(ProcurementRecordOut):
    vendor_id: Id
    purchase_order_id: Id
    invoice_number: Annotated[str, StringConstraints(min_length=1, max_length=60, strip_whitespace=True)]
    invoice_date: date
    due_date: date
    currency: Currency
    subtotal_amount: Money
    tax_amount: Money
    total_amount: Money
    file_id: Id | None
    status: Literal["received", "matched", "mismatch", "approved", "paid", "rejected"]
    approved_by_staff_profile_id: Id | None
    approved_at: datetime | None
    rejection_note: Reason | None
    updated_at: datetime


class PurchaseThreeWayMatchLineOut(ProcurementLineOut):
    ordered_quantity: Money
    accepted_quantity: Money
    invoiced_quantity: Money


class PurchaseThreeWayMatchOut(Contract):
    model_config = ConfigDict(hide_input_in_errors=True)

    purchase_order_id: Id
    vendor_invoice_id: Id
    currency: Currency
    ordered_amount: Money
    received_amount: Money
    invoiced_amount: Money
    lines: Annotated[list[PurchaseThreeWayMatchLineOut], Field(min_length=1, max_length=50)]
    result: Literal["match", "quantity_mismatch", "price_mismatch"]
    computed_at: datetime

    @field_validator("lines")
    @classmethod
    def order_lines(cls, lines: list[PurchaseThreeWayMatchLineOut]) -> list[PurchaseThreeWayMatchLineOut]:
        return _order_lines(lines)

    @model_validator(mode="after")
    def check_matched_lines(self) -> Self:
        if self.result == "match" and any(
            not line.ordered_quantity == line.accepted_quantity == line.invoiced_quantity for line in self.lines
        ):
            raise ValueError("Matched line quantities must agree")
        return self
