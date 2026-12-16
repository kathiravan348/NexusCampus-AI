"""SQLAlchemy mappings for migration 0094_research (M71; NEX-454).

Research projects, grants and budget lines are tenant-owned with forced RLS.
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
