"""M88 contract models (shapes and names as the frozen `statutory-returns.ts`, NEX-452)."""

from datetime import date, datetime
from typing import Literal

from nexus.core.schemas import Contract

InstitutionType = Literal["ey", "k12", "he", "voc", "tp", "sk", "onl", "grp"]
StatutoryReturnRunStatus = Literal["draft", "validating", "needs_fixes", "ready", "submitted", "accepted", "rejected"]
StatutoryReturnIssueSeverity = Literal["error", "warning"]
StatutoryReturnIssueKind = Literal["missing", "invalid", "inconsistent"]
StatutoryReturnRecordEntity = Literal["learner", "staff", "institution", "course", "other"]


class StatutoryReturnFieldOut(Contract):
    key: str
    label: str
    required: bool
    source_module: str


class StatutoryReturnPackOut(Contract):
    id: str
    code: str
    country_code: str
    name: str
    authority: str
    version: int
    effective_from: date
    effective_to: date | None
    institution_types: list[InstitutionType]
    fields: list[StatutoryReturnFieldOut]
    source: str
    demo: bool
    created_at: datetime


class StatutoryReturnRunOut(Contract):
    id: str
    tenant_id: str
    institution_id: str
    pack_id: str
    period_label: str
    status: StatutoryReturnRunStatus
    prepared_by_staff_profile_id: str
    error_count: int
    warning_count: int
    output_file_id: str | None
    submitted_by_staff_profile_id: str | None
    submitted_at: datetime | None
    authority_reference: str | None
    rejection_note: str | None
    created_at: datetime
    updated_at: datetime


class StatutoryReturnRecordRefOut(Contract):
    entity: StatutoryReturnRecordEntity
    id: str


class StatutoryReturnIssueOut(Contract):
    id: str
    tenant_id: str
    run_id: str
    severity: StatutoryReturnIssueSeverity
    kind: StatutoryReturnIssueKind
    field_key: str
    record_ref: StatutoryReturnRecordRefOut | None
    message: str
    resolved_by_staff_profile_id: str | None
    resolved_at: datetime | None
    created_at: datetime
