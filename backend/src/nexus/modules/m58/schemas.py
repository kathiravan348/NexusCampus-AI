"""Response shapes for the frozen M58 procurement contract."""

from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import ConfigDict, Field, StringConstraints, field_validator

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


class RequisitionLineOut(Contract):
    line_no: LineNumber
    stock_item_id: Id | None
    description: Reason
    quantity: Annotated[int, Field(strict=True, ge=1, le=100_000)]
    estimated_unit_cost: Money


class VendorQuoteLineOut(Contract):
    line_no: LineNumber
    unit_price: Money
    lead_time_days: Annotated[int, Field(strict=True, ge=0, le=365)] | None


def _order_lines[Line: (RequisitionLineOut, VendorQuoteLineOut)](lines: list[Line]) -> list[Line]:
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
