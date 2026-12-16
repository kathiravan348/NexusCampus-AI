"""SQLAlchemy mappings for migrations 0092_governance and 0093_policies (M90; NEX-453, NEX-485).

Governance and policy tables are tenant-owned with forced RLS.
"""

from datetime import date, datetime
from typing import Any
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base
from nexus.modules.m47.models import StaffRow

_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)
_FILE_ID = "~ '^[^:/\\\\[:space:]]+$'"
_CK = sa.CheckConstraint


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def _ref(column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def _updated() -> Mapped[datetime]:
    return mapped_column(sa.DateTime(timezone=True), server_default=sa.text("now()"))


class GovernanceBody(StaffRow, Base):
    __tablename__ = "governance_bodies"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_governance_bodies_ref_tenant"),
        _ref("parent_body_id", "governance_bodies"),
        _CK(_label("name", 200), name="name_valid"),
        _CK("kind IN ('governing_board', 'academic_senate', 'committee', 'sub_committee')", name="kind_valid"),
        _CK("(parent_body_id IS NOT NULL) = (kind = 'sub_committee')", name="parent_iff_sub_committee"),
        _CK("parent_body_id IS NULL OR parent_body_id <> id", name="parent_not_self"),
        _CK("m90_valid_members(members)", name="members_valid"),
        _CK("quorum >= 1 AND quorum <= m90_voting_members(members)", name="quorum_valid"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
    )
    institution_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    name: Mapped[str] = mapped_column(sa.String(200))
    kind: Mapped[str] = mapped_column(sa.String(15))
    parent_body_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    members: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    quorum: Mapped[int] = mapped_column(sa.Integer())
    updated_at: Mapped[datetime] = _updated()


class GovernanceMeeting(StaffRow, Base):
    __tablename__ = "governance_meetings"
    __table_args__ = (
        _ref("body_id", "governance_bodies"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_governance_meetings_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_governance_meetings_tenant_client"),
        _CK(_label("title", 200), name="title_valid"),
        _CK("ends_at > starts_at", name="ends_after_starts"),
        _CK("ends_at - starts_at <= interval '12 hours'", name="within_twelve_hours"),
        _CK(f"location IS NULL OR {_label('location', 200)}", name="location_valid"),
        _CK("m90_valid_agenda(agenda)", name="agenda_valid"),
        _CK("status IN ('scheduled', 'held', 'cancelled')", name="status_valid"),
        _CK(f"pack_file_id IS NULL OR pack_file_id {_FILE_ID}", name="pack_file_id_valid"),
        _CK("(cancel_reason IS NOT NULL) = (status = 'cancelled')", name="cancel_reason_iff_cancelled"),
        _CK(f"cancel_reason IS NULL OR {_label('cancel_reason', 300)}", name="cancel_reason_valid"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
        sa.Index("ix_governance_meetings_body", "tenant_id", "body_id", "id"),
    )
    body_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    client_id: Mapped[UUID] = mapped_column(sa.Uuid())
    title: Mapped[str] = mapped_column(sa.String(200))
    starts_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    ends_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    location: Mapped[str | None] = mapped_column(sa.String(200))
    agenda: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    status: Mapped[str] = mapped_column(sa.String(9))
    pack_file_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    cancel_reason: Mapped[str | None] = mapped_column(sa.String(300))
    updated_at: Mapped[datetime] = _updated()


class GovernanceResolution(StaffRow, Base):
    __tablename__ = "governance_resolutions"
    __table_args__ = (
        _ref("meeting_id", "governance_meetings"),
        _ref("recorded_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_governance_resolutions_tenant_client"),
        sa.UniqueConstraint("tenant_id", "number", name="uq_governance_resolutions_tenant_number"),
        _CK("agenda_order >= 1", name="agenda_order_valid"),
        _CK("number ~ '^[A-Z0-9][A-Z0-9/-]{1,30}$'", name="number_valid"),
        _CK(_label("text", 2000), name="text_valid"),
        _CK("votes_for >= 0 AND votes_against >= 0 AND abstentions >= 0", name="votes_valid"),
        _CK("outcome IN ('passed', 'rejected', 'deferred')", name="outcome_valid"),
        _CK("outcome <> 'passed' OR votes_for > votes_against", name="passed_votes"),
        _CK("outcome <> 'rejected' OR votes_for <= votes_against", name="rejected_votes"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
        sa.Index("ix_governance_resolutions_meeting", "tenant_id", "meeting_id", "id"),
    )
    meeting_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    client_id: Mapped[UUID] = mapped_column(sa.Uuid())
    agenda_order: Mapped[int] = mapped_column(sa.Integer())
    number: Mapped[str] = mapped_column(sa.String(31))
    text: Mapped[str] = mapped_column(sa.String(2000))
    votes_for: Mapped[int] = mapped_column(sa.Integer())
    votes_against: Mapped[int] = mapped_column(sa.Integer())
    abstentions: Mapped[int] = mapped_column(sa.Integer())
    outcome: Mapped[str] = mapped_column(sa.String(8))
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    updated_at: Mapped[datetime] = _updated()


class GovernanceMinutes(StaffRow, Base):
    __tablename__ = "governance_minutes"
    __table_args__ = (
        _ref("meeting_id", "governance_meetings"),
        _ref("approved_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_governance_minutes_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "meeting_id", "version", name="uq_governance_minutes_meeting_version"),
        _CK("version >= 1", name="version_valid"),
        _CK(f"file_id {_FILE_ID}", name="file_id_valid"),
        _CK("status IN ('draft', 'approved')", name="status_valid"),
        _CK("(approved_by_staff_profile_id IS NOT NULL) = (status = 'approved')", name="approver_iff_approved"),
        _CK("(approved_at IS NOT NULL) = (status = 'approved')", name="approved_at_iff_approved"),
        _CK("approved_at IS NULL OR approved_at >= created_at", name="approved_at_valid"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
        sa.Index("ix_governance_minutes_meeting", "tenant_id", "meeting_id", "id"),
    )
    meeting_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    version: Mapped[int] = mapped_column(sa.Integer())
    file_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    status: Mapped[str] = mapped_column(sa.String(8))
    approved_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    approved_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = _updated()


class GovernanceMinutesAiSummary(StaffRow, Base):
    __tablename__ = "governance_minutes_ai_summaries"
    __table_args__ = (
        _ref("minutes_id", "governance_minutes"),
        _ref("decided_by_staff_profile_id", "role_profiles"),
        _CK("ai_generated", name="ai_generated_true"),
        _CK(_label("summary", 2000), name="summary_valid"),
        _CK("m90_valid_actions(action_items)", name="action_items_valid"),
        _CK("decision IN ('pending', 'accepted', 'edited', 'rejected')", name="decision_valid"),
        _CK("(decided_by_staff_profile_id IS NOT NULL) = (decision <> 'pending')", name="decider_iff_decided"),
        _CK("(decided_at IS NOT NULL) = (decision <> 'pending')", name="decided_at_iff_decided"),
        _CK("decided_at IS NULL OR decided_at >= created_at", name="decided_at_valid"),
        sa.Index("ix_governance_minutes_ai_summaries_minutes", "tenant_id", "minutes_id", "id"),
    )
    minutes_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    ai_generated: Mapped[bool] = mapped_column(sa.Boolean())
    summary: Mapped[str] = mapped_column(sa.String(2000))
    action_items: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    decision: Mapped[str] = mapped_column(sa.String(8))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))


class Policy(StaffRow, Base):
    __tablename__ = "policies"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        _ref("owner_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_policies_ref_tenant"),
        _CK("code ~ '^[A-Z0-9][A-Z0-9-]{1,31}$'", name="code_valid"),
        _CK(_label("title", 200), name="title_valid"),
        _CK(
            "category IN ('safeguarding', 'academic', 'hr', 'finance', 'it_data', 'health_safety', 'other')",
            name="category_valid",
        ),
        _CK("review_every_months BETWEEN 1 AND 60", name="review_every_months_valid"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
    )
    institution_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    code: Mapped[str] = mapped_column(sa.String(32))
    title: Mapped[str] = mapped_column(sa.String(200))
    category: Mapped[str] = mapped_column(sa.String(13))
    owner_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    review_every_months: Mapped[int] = mapped_column(sa.Integer())
    active: Mapped[bool] = mapped_column(sa.Boolean())
    updated_at: Mapped[datetime] = _updated()


class PolicyVersion(StaffRow, Base):
    __tablename__ = "policy_versions"
    __table_args__ = (
        _ref("policy_id", "policies"),
        _ref("approved_by_staff_profile_id", "role_profiles"),
        _ref("approving_body_id", "governance_bodies"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_policy_versions_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "policy_id", "version", name="uq_policy_versions_policy_version"),
        _CK("version >= 1", name="version_valid"),
        _CK(f"file_id {_FILE_ID}", name="file_id_valid"),
        _CK(_label("change_summary", 1000), name="change_summary_valid"),
        _CK("status IN ('draft', 'approved', 'superseded')", name="status_valid"),
        _CK("(approved_by_staff_profile_id IS NOT NULL) = (status <> 'draft')", name="approver_iff_decided"),
        _CK("(approved_at IS NOT NULL) = (status <> 'draft')", name="approved_at_iff_decided"),
        _CK("approved_at IS NULL OR approved_at >= created_at", name="approved_at_valid"),
        _CK("(effective_from IS NOT NULL) = (status <> 'draft')", name="effective_from_iff_decided"),
        _CK("(next_review_on IS NOT NULL) = (effective_from IS NOT NULL)", name="next_review_iff_effective"),
        _CK("next_review_on IS NULL OR next_review_on > effective_from", name="next_review_after_effective"),
        _CK("m90_valid_audiences(audiences)", name="audiences_valid"),
        _CK("(cardinality(audiences) > 0) = acknowledgement_required", name="audiences_iff_required"),
        _CK(
            "(acknowledge_within_days IS NOT NULL) = acknowledgement_required "
            "AND (acknowledge_within_days IS NULL OR acknowledge_within_days BETWEEN 1 AND 90)",
            name="acknowledge_within_days_valid",
        ),
        _CK("updated_at >= created_at", name="updated_at_valid"),
        sa.Index("ix_policy_versions_policy", "tenant_id", "policy_id", "id"),
        sa.Index(
            "uq_policy_versions_one_approved",
            "tenant_id",
            "policy_id",
            unique=True,
            postgresql_where=sa.text("status = 'approved'"),
        ),
    )
    policy_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    version: Mapped[int] = mapped_column(sa.Integer())
    file_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    change_summary: Mapped[str] = mapped_column(sa.String(1000))
    status: Mapped[str] = mapped_column(sa.String(10))
    approved_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    approved_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    approving_body_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    effective_from: Mapped[date | None] = mapped_column(sa.Date())
    next_review_on: Mapped[date | None] = mapped_column(sa.Date())
    acknowledgement_required: Mapped[bool] = mapped_column(sa.Boolean())
    audiences: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    acknowledge_within_days: Mapped[int | None] = mapped_column(sa.Integer())
    updated_at: Mapped[datetime] = _updated()


class PolicyAcknowledgement(StaffRow, Base):
    __tablename__ = "policy_acknowledgements"
    __table_args__ = (
        _ref("policy_version_id", "policy_versions"),
        _ref("role_profile_id", "role_profiles"),
        _ref("learner_id", "learners"),
        _CK("subject_kind IN ('staff', 'learner', 'guardian')", name="subject_kind_valid"),
        _CK(
            "(role_profile_id IS NOT NULL) = (subject_kind IN ('staff', 'guardian'))",
            name="role_profile_iff_staff_or_guardian",
        ),
        _CK("(learner_id IS NOT NULL) = (subject_kind = 'learner')", name="learner_iff_learner"),
        _CK("created_at >= acknowledged_at", name="created_after_acknowledged"),
        sa.Index("ix_policy_acknowledgements_version", "tenant_id", "policy_version_id", "id"),
        sa.Index(
            "uq_policy_acknowledgements_subject",
            "tenant_id",
            "policy_version_id",
            "subject_kind",
            sa.func.coalesce(sa.column("role_profile_id"), sa.column("learner_id")),
            unique=True,
        ),
    )
    policy_version_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    subject_kind: Mapped[str] = mapped_column(sa.String(8))
    role_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    learner_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    client_id: Mapped[UUID] = mapped_column(sa.Uuid())
    acknowledged_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))

    @property
    def subject(self) -> dict[str, str]:
        subject_id = self.role_profile_id if self.subject_kind != "learner" else self.learner_id
        return {"kind": self.subject_kind, "id": subject_id or ""}
