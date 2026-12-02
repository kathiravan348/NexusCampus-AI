"""SQLAlchemy mappings for migration 0051_inclusion (M38, NEX-305). Every M38 record is restricted personal data (G-6,
V-7): `needs_summary` and notes are never logged, audited or sent to a model."""

from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base, id_column


def _fk(column: str, target: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def _ref(table: str) -> UniqueConstraint:
    return UniqueConstraint("id", "tenant_id", name=f"uq_{table}_ref_tenant")


def _text(column: str, low: int, high: int) -> str:
    return f"{column} = btrim({column}) AND length({column}) BETWEEN {low} AND {high}"


def _ids() -> Mapped[list[str]]:
    return mapped_column(ARRAY(String(ID_LENGTH)))


class InclusionRow:
    id: Mapped[str] = id_column(primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)


class SupportPlan(InclusionRow, Base):
    """An IEP / ILP; read only by the plan team and `m38.plan.manage` holders. `needs_summary` is health-like."""

    __tablename__ = "support_plans"
    __table_args__ = (
        _fk("learner_id", "learners"),
        _fk("coordinator_staff_profile_id", "role_profiles"),
        _ref("support_plans"),
        CheckConstraint("kind IN ('iep', 'ilp', 'accommodation_plan', 'other')", name="kind_valid"),
        CheckConstraint("status IN ('draft', 'active', 'under_review', 'closed')", name="status_valid"),
        CheckConstraint("review_on >= start_on", name="review_on_valid"),
        CheckConstraint(
            "(status = 'closed') = (end_on IS NOT NULL) AND (end_on IS NULL OR end_on >= start_on)", name="end_on_valid"
        ),
        CheckConstraint(
            "cardinality(team_staff_profile_ids) >= 1 AND m29_ids_valid(team_staff_profile_ids, 20) "
            "AND coordinator_staff_profile_id = ANY(team_staff_profile_ids)",
            name="team_valid",
        ),
        CheckConstraint("guardian IN ('invited', 'agreed', 'declined', 'not_applicable')", name="guardian_valid"),
        CheckConstraint(
            "(guardian IN ('agreed', 'declined')) = (guardian_responded_on IS NOT NULL)",
            name="guardian_responded_on_valid",
        ),
        CheckConstraint(_text("strengths", 0, 4000), name="strengths_valid"),
        CheckConstraint(_text("needs_summary", 0, 4000), name="needs_summary_valid"),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        Index("ix_support_plans_learner", "learner_id"),
        Index("ix_support_plans_team", "team_staff_profile_ids", postgresql_using="gin"),
    )
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(String(24))
    status: Mapped[str] = mapped_column(String(16))
    start_on: Mapped[date] = mapped_column(Date())
    review_on: Mapped[date] = mapped_column(Date())
    end_on: Mapped[date | None] = mapped_column(Date())
    coordinator_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    team_staff_profile_ids: Mapped[list[str]] = _ids()
    guardian: Mapped[str] = mapped_column(String(16))
    guardian_responded_on: Mapped[date | None] = mapped_column(Date())
    strengths: Mapped[str] = mapped_column(Text())
    needs_summary: Mapped[str] = mapped_column(Text())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class SupportGoal(InclusionRow, Base):
    """A goal leaves `draft` only with a person's approval; an AI draft keeps the AI's original wording (A-4)."""

    __tablename__ = "support_goals"
    __table_args__ = (
        _fk("plan_id", "support_plans"),
        _fk("approved_by_staff_profile_id", "role_profiles"),
        _ref("support_goals"),
        UniqueConstraint("id", "plan_id", "tenant_id", name="uq_support_goals_plan_ref"),
        CheckConstraint(
            "area IN ('communication', 'literacy', 'numeracy', 'social_emotional', 'motor', 'independence', 'other')",
            name="area_valid",
        ),
        CheckConstraint(_text("statement", 1, 1000), name="statement_valid"),
        CheckConstraint(_text("measure", 1, 500), name="measure_valid"),
        CheckConstraint("m29_ids_valid(outcome_ids, 10)", name="outcome_ids_valid"),
        CheckConstraint("source IN ('manual', 'ai_draft')", name="source_valid"),
        CheckConstraint(
            "(source = 'ai_draft') = (ai_draft_statement IS NOT NULL) AND "
            f"(ai_draft_statement IS NULL OR ({_text('ai_draft_statement', 1, 1000)}))",
            name="ai_draft_valid",
        ),
        CheckConstraint("status IN ('draft', 'active', 'achieved', 'discontinued')", name="status_valid"),
        CheckConstraint(
            "(status <> 'draft') = (approved_by_staff_profile_id IS NOT NULL) AND "
            "(status <> 'draft') = (approved_at IS NOT NULL)",
            name="approval_valid",
        ),
        Index("ix_support_goals_plan", "plan_id"),
    )
    plan_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    area: Mapped[str] = mapped_column(String(24))
    statement: Mapped[str] = mapped_column(Text())
    measure: Mapped[str] = mapped_column(Text())
    target_date: Mapped[date] = mapped_column(Date())
    outcome_ids: Mapped[list[str]] = _ids()
    source: Mapped[str] = mapped_column(String(16))
    ai_draft_statement: Mapped[str | None] = mapped_column(Text())
    status: Mapped[str] = mapped_column(String(16))
    approved_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SupportAccommodation(InclusionRow, Base):
    """An accommodation of the plan (M21 / M33 read active ones later)."""

    __tablename__ = "support_accommodations"
    __table_args__ = (
        _fk("plan_id", "support_plans"),
        _ref("support_accommodations"),
        CheckConstraint(
            "category IN ('extra_time', 'separate_room', 'reader', 'scribe', 'assistive_technology', 'rest_breaks', "
            "'modified_materials', 'seating', 'other')",
            name="category_valid",
        ),
        CheckConstraint(_text("details", 0, 500), name="details_valid"),
        CheckConstraint("applies_to IN ('classroom', 'tests', 'exams', 'all')", name="applies_to_valid"),
        CheckConstraint(
            "(category = 'extra_time') = (extra_time_percent IS NOT NULL) AND "
            "(extra_time_percent IS NULL OR extra_time_percent BETWEEN 1 AND 100)",
            name="extra_time_valid",
        ),
        CheckConstraint("end_on IS NULL OR end_on >= start_on", name="end_on_valid"),
        Index("ix_support_accommodations_plan", "plan_id"),
    )
    plan_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    category: Mapped[str] = mapped_column(String(24))
    details: Mapped[str] = mapped_column(Text())
    applies_to: Mapped[str] = mapped_column(String(16))
    extra_time_percent: Mapped[int | None] = mapped_column(Integer())
    active: Mapped[bool] = mapped_column(Boolean())
    start_on: Mapped[date] = mapped_column(Date())
    end_on: Mapped[date | None] = mapped_column(Date())


class SupportSession(InclusionRow, Base):
    """A delivered support session; `note` is personal data (V-7). `request_key` is server-only (the replay key)."""

    __tablename__ = "support_sessions"
    __table_args__ = (
        _fk("plan_id", "support_plans"),
        _fk("delivered_by_staff_profile_id", "role_profiles"),
        ForeignKeyConstraint(
            ["goal_id", "plan_id", "tenant_id"],
            ["support_goals.id", "support_goals.plan_id", "support_goals.tenant_id"],
        ),
        _ref("support_sessions"),
        UniqueConstraint(
            "plan_id", "delivered_by_staff_profile_id", "request_key", name="uq_support_sessions_recorder_key"
        ),
        CheckConstraint("minutes BETWEEN 1 AND 600", name="minutes_valid"),
        CheckConstraint(f"note IS NULL OR ({_text('note', 0, 2000)})", name="note_valid"),
        CheckConstraint("request_key IS NULL OR length(request_key) BETWEEN 1 AND 255", name="request_key_valid"),
    )
    plan_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    goal_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    date: Mapped[date] = mapped_column(Date())
    minutes: Mapped[int] = mapped_column(Integer())
    delivered_by_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    note: Mapped[str | None] = mapped_column(Text())
    request_key: Mapped[str | None] = mapped_column(String(255))


class SupportGoalProgress(InclusionRow, Base):
    """A progress rating on one goal; `note` is personal data (V-7). `request_key` is server-only."""

    __tablename__ = "support_goal_progress"
    __table_args__ = (
        _fk("goal_id", "support_goals"),
        _fk("recorded_by_staff_profile_id", "role_profiles"),
        _ref("support_goal_progress"),
        UniqueConstraint(
            "goal_id", "recorded_by_staff_profile_id", "request_key", name="uq_support_goal_progress_recorder_key"
        ),
        CheckConstraint("rating IN ('not_started', 'emerging', 'progressing', 'achieved')", name="rating_valid"),
        CheckConstraint(f"note IS NULL OR ({_text('note', 0, 2000)})", name="note_valid"),
        CheckConstraint("request_key IS NULL OR length(request_key) BETWEEN 1 AND 255", name="request_key_valid"),
    )
    goal_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    recorded_on: Mapped[date] = mapped_column(Date())
    rating: Mapped[str] = mapped_column(String(16))
    note: Mapped[str | None] = mapped_column(Text())
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    request_key: Mapped[str | None] = mapped_column(String(255))
