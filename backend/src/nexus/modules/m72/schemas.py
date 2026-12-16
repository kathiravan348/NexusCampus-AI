"""M72 accreditation contract models (shapes and names as the frozen `accreditation.ts`, NEX-455)."""

from datetime import datetime
from typing import Literal

from nexus.core.schemas import Contract

FrameworkStatus = Literal["draft", "active", "retired"]
InstitutionType = Literal["ey", "k12", "he", "voc", "tp", "sk", "onl", "grp"]
EvidenceStatus = Literal["proposed", "accepted", "rejected"]
SelfStudyStatus = Literal["drafting", "in_review", "approved", "submitted"]


class AccreditationFrameworkOut(Contract):
    id: str
    tenant_id: str | None
    code: str
    name: str
    authority: str
    country: str | None
    institution_types: list[InstitutionType]
    version: str
    status: FrameworkStatus
    demo: bool
    created_at: datetime
    updated_at: datetime


class AccreditationCriterionOut(Contract):
    id: str
    framework_id: str
    parent_id: str | None
    code: str
    title: str
    description: str | None
    weight: float | None
    sort_order: int
    created_at: datetime
    updated_at: datetime


class EvidenceSourceRefOut(Contract):
    entity: str
    id: str


class AccreditationEvidenceLinkOut(Contract):
    id: str
    tenant_id: str
    institution_id: str
    criterion_id: str
    source_module: str
    source_ref: EvidenceSourceRefOut | None
    file_id: str | None
    summary: str
    ai_suggested: bool
    status: EvidenceStatus
    reviewed_by_staff_profile_id: str | None
    reviewed_at: datetime | None
    created_at: datetime
    updated_at: datetime


class SelfStudySectionOut(Contract):
    criterion_id: str
    body: str
    ai_drafted: bool
    reviewed_by_staff_profile_id: str | None
    reviewed_at: datetime | None


class AccreditationSelfStudyReportOut(Contract):
    id: str
    tenant_id: str
    institution_id: str
    framework_id: str
    cycle_label: str
    status: SelfStudyStatus
    sections: list[SelfStudySectionOut]
    approved_by_staff_profile_id: str | None
    approved_at: datetime | None
    submitted_at: datetime | None
    output_file_id: str | None
    created_at: datetime
    updated_at: datetime
