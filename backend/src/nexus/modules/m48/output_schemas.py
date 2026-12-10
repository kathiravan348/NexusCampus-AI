"""M48 output contract models (shapes and names as the frozen `payroll-outputs.ts`, NEX-443)."""

from datetime import date, datetime
from typing import Annotated, Literal, Self

from pydantic import StringConstraints, model_validator

from nexus.core.schemas import Contract


class StatutoryFilingOut(Contract):
    id: str
    tenant_id: str
    institution_id: str
    country_code: str
    kind: str
    rule_pack_id: str
    period_start: date
    period_end: date
    pay_run_ids: list[str]
    status: Literal["draft", "generated", "submitted", "accepted", "rejected"]
    file: str | None
    submitted_by_staff_profile_id: str | None
    submitted_at: datetime | None
    external_reference: str | None
    rejection_note: str | None
    created_at: datetime
    updated_at: datetime


class BankPaymentFileOut(Contract):
    id: str
    tenant_id: str
    pay_run_id: str
    provider_key: str
    format: Literal["csv", "fixed_width", "xml"]
    currency: str
    line_count: int
    total_amount: int
    sha256: str
    file: str
    status: Literal["generated", "downloaded", "confirmed_paid", "cancelled"]
    downloaded_by_staff_profile_id: str | None
    downloaded_at: datetime | None
    created_at: datetime
    updated_at: datetime


class AnomalyReasonOut(Contract):
    field: str
    detail: str


class PayrollAnomalyFlagOut(Contract):
    id: str
    tenant_id: str
    pay_run_id: str
    payslip_id: str | None
    ai_generated: Literal[True]
    kind: Literal[
        "pay_jump", "negative_net_risk", "duplicate_payee", "missing_component", "statutory_mismatch", "other"
    ]
    severity: Literal["info", "warning", "critical"]
    reasons: list[AnomalyReasonOut]
    created_at: datetime
    resolution: Literal["open", "confirmed_issue", "dismissed"]
    resolved_by_staff_profile_id: str | None
    resolved_at: datetime | None
    resolution_note: str | None  # decrypted for the response; never logged


Note = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class AnomalyFlagDecisionIn(Contract):
    """`AnomalyFlagDecisionInputSchema`: the note is required when the flag is dismissed (V-2, V-7: never logged)."""

    resolution: Literal["confirmed_issue", "dismissed"]
    note: Note | None

    @model_validator(mode="after")
    def _note(self) -> Self:
        if self.resolution == "dismissed" and self.note is None:
            raise ValueError("note")
        return self
