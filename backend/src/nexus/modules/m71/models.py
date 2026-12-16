"""SQLAlchemy mappings for migrations 0094_research and 0095_research_outputs (M71; NEX-454, NEX-488).

Research projects, grants, budget lines, publications and ethics approvals are tenant-owned with forced RLS.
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
_CURRENCY = "currency ~ '^[A-Z]{3}$'"
_AWARD = "(status IN ('awarded', 'closed'))"
_FILE_ID = "~ '^[^:/\\\\[:space:]]+$'"
_VALIDITY = "(status IN ('approved', 'approved_with_conditions', 'expired'))"
_DECIDED = "(status IN ('approved', 'approved_with_conditions', 'expired', 'rejected'))"
_CK = sa.CheckConstraint


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def _ref(column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def _updated() -> Mapped[datetime]:
    return mapped_column(sa.DateTime(timezone=True), server_default=sa.text("now()"))


class ResearchProject(StaffRow, Base):
    __tablename__ = "research_projects"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_research_projects_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_research_projects_client"),
        sa.UniqueConstraint("tenant_id", "code", name="uq_research_projects_code"),
        _CK("code ~ '^[A-Z0-9][A-Z0-9/-]{1,31}$'", name="code_valid"),
        _CK(_label("title", 300), name="title_valid"),
        _CK(f"summary IS NULL OR ({_label('summary', 2000)})", name="summary_valid"),
        _CK("status IN ('proposed', 'active', 'completed', 'withdrawn')", name="status_valid"),
        _CK("end_on IS NULL OR end_on >= start_on", name="end_on_valid"),
        _CK("status <> 'completed' OR end_on IS NOT NULL", name="completed_has_end_on"),
        _CK("m71_valid_team(team)", name="team_valid"),
        _CK("m71_valid_ids(learner_ids)", name="learner_ids_valid"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
    )
    institution_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    client_id: Mapped[UUID] = mapped_column(sa.Uuid())
    code: Mapped[str] = mapped_column(sa.String(32))
    title: Mapped[str] = mapped_column(sa.String(300))
    summary: Mapped[str | None] = mapped_column(sa.String(2000))
    status: Mapped[str] = mapped_column(sa.String(9))
    start_on: Mapped[date] = mapped_column(sa.Date())
    end_on: Mapped[date | None] = mapped_column(sa.Date())
    team: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    learner_ids: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    updated_at: Mapped[datetime] = _updated()


class ResearchGrant(StaffRow, Base):
    __tablename__ = "research_grants"
    __table_args__ = (
        _ref("project_id", "research_projects"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_research_grants_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_research_grants_client"),
        _CK(_label("sponsor_name", 200), name="sponsor_name_valid"),
        _CK(f"sponsor_reference IS NULL OR ({_label('sponsor_reference', 100)})", name="sponsor_reference_valid"),
        _CK("provider_key IS NULL OR provider_key ~ '^[a-z][a-z0-9_]{1,40}$'", name="provider_key_valid"),
        _CK("status IN ('drafting', 'submitted', 'awarded', 'declined', 'closed')", name="status_valid"),
        _CK(_CURRENCY, name="currency_valid"),
        _CK("requested_amount >= 1", name="requested_amount_valid"),
        _CK("awarded_amount IS NULL OR awarded_amount BETWEEN 1 AND requested_amount", name="awarded_amount_valid"),
        _CK(f"(awarded_amount IS NOT NULL) = {_AWARD}", name="award_iff_awarded"),
        _CK(f"(awarded_on IS NOT NULL) = {_AWARD}", name="awarded_on_iff_awarded"),
        _CK(f"(starts_on IS NOT NULL) = {_AWARD}", name="starts_on_iff_awarded"),
        _CK(f"(ends_on IS NOT NULL) = {_AWARD}", name="ends_on_iff_awarded"),
        _CK("starts_on IS NULL OR ends_on IS NULL OR ends_on > starts_on", name="ends_after_starts"),
        _CK("(submitted_at IS NOT NULL) = (status <> 'drafting')", name="submitted_iff_not_drafting"),
        _CK("submitted_at IS NULL OR submitted_at >= created_at", name="submitted_at_valid"),
        _CK("agreement_file_id IS NULL OR agreement_file_id ~ '^[^:/\\\\[:space:]]+$'", name="agreement_file_id_valid"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
        sa.Index("ix_research_grants_project", "tenant_id", "project_id", "id"),
    )
    project_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    client_id: Mapped[UUID] = mapped_column(sa.Uuid())
    sponsor_name: Mapped[str] = mapped_column(sa.String(200))
    sponsor_reference: Mapped[str | None] = mapped_column(sa.String(100))
    provider_key: Mapped[str | None] = mapped_column(sa.String(41))
    status: Mapped[str] = mapped_column(sa.String(9))
    currency: Mapped[str] = mapped_column(sa.String(3))
    requested_amount: Mapped[int] = mapped_column(sa.BigInteger())
    awarded_amount: Mapped[int | None] = mapped_column(sa.BigInteger())
    submitted_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    awarded_on: Mapped[date | None] = mapped_column(sa.Date())
    starts_on: Mapped[date | None] = mapped_column(sa.Date())
    ends_on: Mapped[date | None] = mapped_column(sa.Date())
    agreement_file_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    updated_at: Mapped[datetime] = _updated()


class ResearchBudgetLine(StaffRow, Base):
    __tablename__ = "research_budget_lines"
    __table_args__ = (
        _ref("grant_id", "research_grants"),
        _CK("category IN ('staff', 'equipment', 'consumables', 'travel', 'overhead', 'other')", name="category_valid"),
        _CK(_label("label", 200), name="label_valid"),
        _CK(_CURRENCY, name="currency_valid"),
        _CK("budget_amount >= 0", name="budget_amount_valid"),
        _CK("spent_amount >= 0", name="spent_amount_valid"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
        sa.Index("ix_research_budget_lines_grant", "tenant_id", "grant_id", "id"),
    )
    grant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    category: Mapped[str] = mapped_column(sa.String(11))
    label: Mapped[str] = mapped_column(sa.String(200))
    currency: Mapped[str] = mapped_column(sa.String(3))
    budget_amount: Mapped[int] = mapped_column(sa.BigInteger())
    spent_amount: Mapped[int] = mapped_column(sa.BigInteger())
    updated_at: Mapped[datetime] = _updated()


class ResearchPublication(StaffRow, Base):
    __tablename__ = "research_publications"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        _ref("project_id", "research_projects"),
        _CK(
            "kind IN ('journal_article', 'conference_paper', 'book', 'book_chapter', 'thesis', 'report', "
            "'dataset', 'other')",
            name="kind_valid",
        ),
        _CK(_label("title", 500), name="title_valid"),
        _CK(f"venue IS NULL OR ({_label('venue', 300)})", name="venue_valid"),
        _CK("status IN ('draft', 'submitted', 'accepted', 'published', 'rejected')", name="status_valid"),
        _CK("doi IS NULL OR doi ~ '^10\\.[0-9]{4,9}/[^[:space:]]{1,200}$'", name="doi_valid"),
        _CK("(published_on IS NOT NULL) = (status = 'published')", name="published_on_iff_published"),
        _CK("m71_valid_authors(authors)", name="authors_valid"),
        _CK(f"file_id IS NULL OR file_id {_FILE_ID}", name="file_id_valid"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
        sa.Index("ix_research_publications_project", "tenant_id", "project_id", "id"),
    )
    institution_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    project_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(sa.String(16))
    title: Mapped[str] = mapped_column(sa.String(500))
    venue: Mapped[str | None] = mapped_column(sa.String(300))
    status: Mapped[str] = mapped_column(sa.String(9))
    doi: Mapped[str | None] = mapped_column(sa.String(220))
    published_on: Mapped[date | None] = mapped_column(sa.Date())
    authors: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    file_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    open_access: Mapped[bool] = mapped_column(sa.Boolean())
    updated_at: Mapped[datetime] = _updated()


class ResearchEthicsApproval(StaffRow, Base):
    __tablename__ = "research_ethics_approvals"
    __table_args__ = (
        _ref("project_id", "research_projects"),
        _ref("decided_by_staff_profile_id", "role_profiles"),
        _CK(_label("committee_name", 200), name="committee_name_valid"),
        _CK(f"reference IS NULL OR ({_label('reference', 100)})", name="reference_valid"),
        _CK("risk_level IN ('minimal', 'low', 'moderate', 'high')", name="risk_level_valid"),
        _CK(
            "status IN ('draft', 'submitted', 'approved', 'approved_with_conditions', 'rejected', 'expired', "
            "'withdrawn')",
            name="status_valid",
        ),
        _CK("NOT involves_minors OR involves_human_participants", name="minors_need_participants"),
        _CK("(submitted_at IS NOT NULL) = (status <> 'draft')", name="submitted_iff_not_draft"),
        _CK(f"(decided_by_staff_profile_id IS NOT NULL) = {_DECIDED}", name="decider_iff_decided"),
        _CK(f"(decided_at IS NOT NULL) = {_DECIDED}", name="decided_at_iff_decided"),
        _CK(
            "(conditions IS NOT NULL) = (status = 'approved_with_conditions') "
            f"AND (conditions IS NULL OR ({_label('conditions', 1000)}))",
            name="conditions_iff_conditional",
        ),
        _CK(f"(valid_from IS NOT NULL) = {_VALIDITY}", name="valid_from_iff_validity"),
        _CK(f"(valid_until IS NOT NULL) = {_VALIDITY}", name="valid_until_iff_validity"),
        _CK("valid_from IS NULL OR valid_until IS NULL OR valid_until > valid_from", name="valid_until_after_from"),
        _CK("submitted_at IS NULL OR submitted_at >= created_at", name="submitted_at_valid"),
        _CK("decided_at IS NULL OR submitted_at IS NULL OR decided_at >= submitted_at", name="decided_at_valid"),
        _CK(f"decision_file_id IS NULL OR decision_file_id {_FILE_ID}", name="decision_file_id_valid"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
        sa.Index("ix_research_ethics_approvals_project", "tenant_id", "project_id", "id"),
    )
    project_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    committee_name: Mapped[str] = mapped_column(sa.String(200))
    reference: Mapped[str | None] = mapped_column(sa.String(100))
    risk_level: Mapped[str] = mapped_column(sa.String(8))
    involves_human_participants: Mapped[bool] = mapped_column(sa.Boolean())
    involves_minors: Mapped[bool] = mapped_column(sa.Boolean())
    status: Mapped[str] = mapped_column(sa.String(24))
    submitted_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    conditions: Mapped[str | None] = mapped_column(sa.String(1000))
    valid_from: Mapped[date | None] = mapped_column(sa.Date())
    valid_until: Mapped[date | None] = mapped_column(sa.Date())
    decision_file_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    updated_at: Mapped[datetime] = _updated()
