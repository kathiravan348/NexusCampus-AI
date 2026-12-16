"""M71 research contract models (shapes and names as the frozen `research.ts` and `research-outputs.ts`)."""

from datetime import date, datetime
from typing import Literal

from nexus.core.schemas import Contract

ResearchTeamRole = Literal["principal_investigator", "co_investigator", "researcher", "assistant"]
ResearchProjectStatus = Literal["proposed", "active", "completed", "withdrawn"]
ResearchGrantStatus = Literal["drafting", "submitted", "awarded", "declined", "closed"]
ResearchBudgetCategory = Literal["staff", "equipment", "consumables", "travel", "overhead", "other"]
ResearchPublicationKind = Literal[
    "journal_article", "conference_paper", "book", "book_chapter", "thesis", "report", "dataset", "other"
]
ResearchPublicationStatus = Literal["draft", "submitted", "accepted", "published", "rejected"]
ResearchRiskLevel = Literal["minimal", "low", "moderate", "high"]
ResearchEthicsStatus = Literal[
    "draft", "submitted", "approved", "approved_with_conditions", "rejected", "expired", "withdrawn"
]


class ResearchTeamMemberOut(Contract):
    staff_profile_id: str
    role: ResearchTeamRole


class ResearchProjectOut(Contract):
    id: str
    tenant_id: str
    institution_id: str
    code: str
    title: str
    summary: str | None
    status: ResearchProjectStatus
    start_on: date
    end_on: date | None
    team: list[ResearchTeamMemberOut]
    learner_ids: list[str]
    created_at: datetime
    updated_at: datetime


class ResearchGrantOut(Contract):
    id: str
    tenant_id: str
    project_id: str
    sponsor_name: str
    sponsor_reference: str | None
    provider_key: str | None
    status: ResearchGrantStatus
    currency: str
    requested_amount: int
    awarded_amount: int | None
    submitted_at: datetime | None
    awarded_on: date | None
    starts_on: date | None
    ends_on: date | None
    agreement_file_id: str | None
    created_at: datetime
    updated_at: datetime


class ResearchBudgetLineOut(Contract):
    id: str
    tenant_id: str
    grant_id: str
    category: ResearchBudgetCategory
    label: str
    currency: str
    budget_amount: int
    spent_amount: int
    created_at: datetime
    updated_at: datetime


class ResearchPublicationAuthorOut(Contract):
    order: int
    staff_profile_id: str | None
    learner_id: str | None
    external_name: str | None


class ResearchPublicationOut(Contract):
    id: str
    tenant_id: str
    institution_id: str
    project_id: str | None
    kind: ResearchPublicationKind
    title: str
    venue: str | None
    status: ResearchPublicationStatus
    doi: str | None
    published_on: date | None
    authors: list[ResearchPublicationAuthorOut]
    file_id: str | None
    open_access: bool
    created_at: datetime
    updated_at: datetime


class ResearchEthicsApprovalOut(Contract):
    id: str
    tenant_id: str
    project_id: str
    committee_name: str
    reference: str | None
    risk_level: ResearchRiskLevel
    involves_human_participants: bool
    involves_minors: bool
    status: ResearchEthicsStatus
    submitted_at: datetime | None
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    conditions: str | None
    valid_from: date | None
    valid_until: date | None
    decision_file_id: str | None
    created_at: datetime
    updated_at: datetime
