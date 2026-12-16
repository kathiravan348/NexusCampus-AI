"""Read contracts for scholarship and aid records."""

from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import ConfigDict, Field, StringConstraints

from nexus.core.schemas import Contract

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Currency = Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")]
Money = Annotated[int, Field(ge=0, le=9007199254740991)]
ApplicationStatus = Literal["draft", "submitted", "under_review", "approved", "rejected", "withdrawn"]


class AidRecordOut(Contract):
    model_config = ConfigDict(hide_input_in_errors=True)

    id: Id
    tenant_id: Id
    created_at: datetime
    updated_at: datetime


class AidSponsorOut(AidRecordOut):
    name: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    kind: Literal["government", "csr", "ngo", "donor", "institution"]
    external_ref: Annotated[str, StringConstraints(min_length=1, max_length=100)] | None
    contact_email: Annotated[str, StringConstraints(min_length=1, max_length=254)] | None
    active: bool


class RenewalOut(Contract):
    min_gpa: Annotated[float, Field(ge=0, le=10)] | None
    min_attendance_percent: Annotated[int, Field(ge=0, le=100)] | None


class AidProgrammeOut(AidRecordOut):
    institution_id: Id | None
    code: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9-]{2,30}$")]
    name: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    sponsor_id: Id | None
    kind: Literal["merit", "need_based", "sports", "category", "other"]
    currency: Currency
    max_award_amount: Annotated[int, Field(ge=1, le=9007199254740991)]
    budget_amount: Money | None
    opens_on: date
    closes_on: date
    means_tested: bool
    renewal: RenewalOut | None
    active: bool


class AidApplicationOut(AidRecordOut):
    programme_id: Id
    learner_id: Id
    academic_year_id: Id
    status: ApplicationStatus
    statement: Annotated[str, StringConstraints(max_length=4000)] | None
    document_file_ids: Annotated[list[Id], Field(max_length=10)]
    submitted_at: datetime | None
    decided_by_staff_profile_id: Id | None
    decided_at: datetime | None
    decision_note: Annotated[str, StringConstraints(min_length=1, max_length=500)] | None


class AidMeansTestOut(AidRecordOut):
    application_id: Id
    currency: Currency
    household_size: Annotated[int, Field(ge=1, le=30)]
    annual_household_income: Money | None
    dependants: Annotated[int, Field(ge=0, le=29)]
    income_band: Literal["low", "lower_middle", "middle", "upper"]
    evidence_file_ids: Annotated[list[Id], Field(max_length=10)]
    assessed_by_staff_profile_id: Id
    assessed_at: datetime


class AidAwardOut(AidRecordOut):
    programme_id: Id
    application_id: Id
    learner_id: Id
    academic_year_id: Id
    currency: Currency
    amount: Annotated[int, Field(ge=1, le=9007199254740991)]
    status: Literal["offered", "accepted", "declined", "active", "suspended", "ended"]
    offered_by_staff_profile_id: Id
    offered_at: datetime
    responded_at: datetime | None
    award_letter_file_id: Id | None
    end_reason: Annotated[str, StringConstraints(min_length=1, max_length=300)] | None


class AidRenewalCheckOut(AidRecordOut):
    award_id: Id
    academic_year_id: Id
    gpa: Annotated[float, Field(ge=0, le=10)] | None
    attendance_percent: Annotated[int, Field(ge=0, le=100)] | None
    result: Literal["pending", "met", "not_met", "waived"]
    decided_by_staff_profile_id: Id | None
    decided_at: datetime | None
    note: Annotated[str, StringConstraints(min_length=1, max_length=500)] | None


class AidDisbursementOut(AidRecordOut):
    award_id: Id
    currency: Currency
    amount: Annotated[int, Field(ge=1, le=9007199254740991)]
    method: Literal["fee_credit", "bank_transfer", "cheque"]
    fee_invoice_id: Id | None
    status: Literal["scheduled", "posted", "reversed"]
    scheduled_on: date
    posted_at: datetime | None
    reversal_reason: Annotated[str, StringConstraints(min_length=1, max_length=300)] | None


class AidSponsorReportOut(AidRecordOut):
    sponsor_id: Id
    period_start: date
    period_end: date
    currency: Currency
    award_count: Annotated[int, Field(ge=0)]
    disbursed_amount: Money
    status: Literal["draft", "shared"]
    file_id: Id | None
    shared_by_staff_profile_id: Id | None
    shared_at: datetime | None


Reason = Annotated[str, StringConstraints(min_length=1, max_length=300)]


class AidEligibilityMatchOut(Contract):
    model_config = ConfigDict(hide_input_in_errors=True)

    id: Id
    tenant_id: Id
    application_id: Id
    ai_generated: Literal[True]
    suggested_programme_ids: Annotated[list[Id], Field(min_length=1, max_length=5)]
    reasons: Annotated[list[Reason], Field(min_length=1, max_length=5)] | None
    created_at: datetime
    decision: Literal["pending", "accepted", "rejected"]
    decided_by_staff_profile_id: Id | None
    decided_at: datetime | None
