"""M88 contract models (shapes and names as the frozen `statutory-returns.ts` and `archive.ts`, NEX-452, NEX-483)."""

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


ArchiveRecordKind = Literal[
    "transcript", "certificate", "register", "statutory_return", "staff_record", "minutes", "other"
]
ArchiveRecordSubjectEntity = Literal["learner", "staff", "institution", "course", "other"]
RetentionState = Literal["active", "archived", "crypto_shredded"]
ArchiveRecordVersionReason = Literal["initial", "correction", "reissue"]


class ArchiveRecordSubjectOut(Contract):
    entity: ArchiveRecordSubjectEntity
    id: str


class ArchiveRecordOut(Contract):
    id: str
    tenant_id: str
    institution_id: str
    kind: ArchiveRecordKind
    title: str
    subject: ArchiveRecordSubjectOut | None
    source_module: str
    current_version: int
    retention_state: RetentionState
    retain_until: date | None
    legal_hold: bool
    legal_hold_note: str | None
    created_at: datetime
    updated_at: datetime


class ArchiveRecordVersionOut(Contract):
    id: str
    tenant_id: str
    record_id: str
    version: int
    file_id: str
    sha256: str
    size_bytes: int
    media_type: str
    reason: ArchiveRecordVersionReason
    correction_note: str | None
    supersedes_version: int | None
    recorded_by_staff_profile_id: str
    created_at: datetime
