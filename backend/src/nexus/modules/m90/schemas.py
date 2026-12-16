"""M90 governance contract models (shapes and names as the frozen `governance.ts`, NEX-453)."""

from datetime import date, datetime
from typing import Literal

from nexus.core.schemas import Contract

GovernanceBodyKind = Literal["governing_board", "academic_senate", "committee", "sub_committee"]
GovernanceMemberRole = Literal["chair", "secretary", "member", "observer"]
GovernanceMeetingStatus = Literal["scheduled", "held", "cancelled"]
GovernanceResolutionOutcome = Literal["passed", "rejected", "deferred"]
GovernanceMinutesStatus = Literal["draft", "approved"]
GovernanceMinutesAiSummaryDecision = Literal["pending", "accepted", "edited", "rejected"]


class GovernanceBodyMemberOut(Contract):
    staff_profile_id: str
    role: GovernanceMemberRole


class GovernanceBodyOut(Contract):
    id: str
    tenant_id: str
    institution_id: str | None
    name: str
    kind: GovernanceBodyKind
    parent_body_id: str | None
    members: list[GovernanceBodyMemberOut]
    quorum: int
    created_at: datetime
    updated_at: datetime


class GovernanceAgendaItemOut(Contract):
    order: int
    title: str
    presenter_staff_profile_id: str | None
    paper_file_ids: list[str]


class GovernanceMeetingOut(Contract):
    id: str
    tenant_id: str
    body_id: str
    title: str
    starts_at: datetime
    ends_at: datetime
    location: str | None
    agenda: list[GovernanceAgendaItemOut]
    status: GovernanceMeetingStatus
    pack_file_id: str | None
    cancel_reason: str | None
    created_at: datetime
    updated_at: datetime


class GovernanceResolutionOut(Contract):
    id: str
    tenant_id: str
    meeting_id: str
    agenda_order: int
    number: str
    text: str
    votes_for: int
    votes_against: int
    abstentions: int
    outcome: GovernanceResolutionOutcome
    recorded_by_staff_profile_id: str
    created_at: datetime
    updated_at: datetime


class GovernanceMinutesOut(Contract):
    id: str
    tenant_id: str
    meeting_id: str
    version: int
    file_id: str
    status: GovernanceMinutesStatus
    approved_by_staff_profile_id: str | None
    approved_at: datetime | None
    created_at: datetime
    updated_at: datetime


class GovernanceMinutesActionItemOut(Contract):
    text: str
    owner_staff_profile_id: str | None
    due_on: date | None


class GovernanceMinutesAiSummaryOut(Contract):
    id: str
    tenant_id: str
    minutes_id: str
    ai_generated: Literal[True]
    summary: str
    action_items: list[GovernanceMinutesActionItemOut]
    created_at: datetime
    decision: GovernanceMinutesAiSummaryDecision
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
