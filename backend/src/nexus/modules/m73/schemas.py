"""M73 response and input contracts (`frontend/packages/contracts/src/group-console.ts`)."""

from datetime import date, datetime
from typing import Annotated, Any, Literal

from pydantic import Field

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import RecordId, WriteInput

KpiCode = Literal[
    "enrolment",
    "attendance_rate",
    "fee_collection_rate",
    "fees_outstanding",
    "staff_count",
    "staff_attendance_rate",
    "admissions_conversion",
    "learner_staff_ratio",
]
Kind = Literal["fee_heads", "grading_schemes", "curriculum", "content", "policies", "message_templates", "store_items"]
CatalogueStatus = Literal["draft", "published", "retired"]
Mode = Literal["inherit", "copy"]
Lock = Literal["locked", "default"]
StatementStatus = Literal["draft", "issued", "paid", "disputed"]
Decision = Literal["pending", "accepted", "dismissed"]


class KpiValueOut(Contract):
    tenant_id: str
    group_id: str
    institution_id: str | None
    campus_id: str | None
    code: KpiCode
    period_from: date
    period_to: date
    unit: Literal["count", "bps", "minor_units"]
    value: int | None
    currency: str | None
    suppressed: bool
    computed_at: datetime


class CatalogueItemOut(Contract):
    id: str
    tenant_id: str
    group_id: str
    kind: Kind
    source_ref_id: str
    name: str
    version: int
    status: CatalogueStatus
    published_at: datetime | None
    created_at: datetime
    updated_at: datetime


class AdoptionOut(Contract):
    id: str
    tenant_id: str
    item_id: str
    institution_id: str
    adopted_version: int
    mode: Mode
    adopted_at: datetime


class GroupSettingOut(Contract):
    id: str
    tenant_id: str
    group_id: str
    key: str
    value: Any
    lock: Lock
    updated_by_staff_profile_id: str
    updated_at: datetime


class SettingOverrideOut(Contract):
    id: str
    tenant_id: str
    institution_id: str
    key: str
    value: Any
    set_by_staff_profile_id: str
    set_at: datetime


class AgreementOut(Contract):
    id: str
    tenant_id: str
    group_id: str
    institution_id: str
    basis: Literal["percent_of_fees", "fixed_per_learner", "fixed_monthly"]
    rate_bps: int | None
    amount_minor: int | None
    currency: str
    starts_on: date
    ends_on: date | None
    status: Literal["active", "ended"]
    document_file_id: str | None


class StatementOut(Contract):
    id: str
    tenant_id: str
    agreement_id: str
    institution_id: str
    period_from: date
    period_to: date
    base_minor: int
    royalty_minor: int
    currency: str
    status: StatementStatus
    issued_at: datetime | None
    paid_at: datetime | None
    provider_reference: str | None
    corrects_statement_id: str | None
    created_at: datetime


class ComparisonOut(Contract):
    id: str
    tenant_id: str
    group_id: str
    kpi_codes: list[KpiCode]
    institution_ids: list[str]
    period_from: date
    period_to: date
    summary: str
    reasons: list[str]
    decision: Decision
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime


class ComparisonDecisionIn(WriteInput):
    decision: Literal["accepted", "dismissed"]


class CatalogueStatusIn(WriteInput):
    status: Literal["published", "retired"]


class AdoptionIn(WriteInput):
    item_id: RecordId
    institution_id: RecordId
    mode: Mode


class GroupSettingIn(WriteInput):
    value: str | int
    lock: Lock


class SettingOverrideIn(WriteInput):
    institution_id: RecordId
    value: str | int


class CorrectionIn(WriteInput):
    """The corrected fee total. The server works out the royalty (D261)."""

    base_minor: Annotated[int, Field(ge=0, le=100_000_000_000)]
