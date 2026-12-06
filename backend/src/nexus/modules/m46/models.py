"""SQLAlchemy mappings for migration 0052_early_warning (M46, NEX-290). Risk data is never shown to learners or families
(A-3); review notes, plans and outcomes are personal data (V-7) and are never logged or audited. `review_key` and
`request_keys` are server-only replay keys, never fields."""

from datetime import date, datetime
from typing import Any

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
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base, id_column

CIPHER = "'^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'"


def _fk(column: str, target: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def _ref(table: str) -> UniqueConstraint:
    return UniqueConstraint("id", "tenant_id", name=f"uq_{table}_ref_tenant")


def _text(column: str, low: int, high: int) -> str:
    return f"{column} = btrim({column}) AND length({column}) BETWEEN {low} AND {high}"


def _count(column: str) -> CheckConstraint:
    return CheckConstraint(f"{column} >= 0", name=f"{column}_valid")


def _bps(column: str) -> CheckConstraint:
    return CheckConstraint(f"{column} IS NULL OR {column} BETWEEN 0 AND 10000", name=f"{column}_valid")


class EarlyWarningRow:
    id: Mapped[str] = id_column(primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)


class EngagementSnapshot(EarlyWarningRow, Base):
    """Engagement counts for one learner and period (course space, or null = all courses); `id` is server-only."""

    __tablename__ = "engagement_snapshots"
    __table_args__ = (
        _fk("learner_id", "learners"),
        _fk("course_space_id", "course_spaces"),
        _ref("engagement_snapshots"),
        UniqueConstraint(
            "learner_id",
            "course_space_id",
            "period_start",
            "period_end",
            name="uq_engagement_snapshots_period",
            postgresql_nulls_not_distinct=True,
        ),
        CheckConstraint("period_end >= period_start", name="period_valid"),
        _count("logins"),
        _count("active_minutes"),
        _count("items_completed"),
        _count("submissions_on_time"),
        _count("submissions_late"),
        _count("submissions_missing"),
        _bps("attendance_bps"),
        _bps("average_score_bps"),
    )
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    course_space_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    period_start: Mapped[date] = mapped_column(Date())
    period_end: Mapped[date] = mapped_column(Date())
    logins: Mapped[int] = mapped_column(Integer())
    active_minutes: Mapped[int] = mapped_column(Integer())
    items_completed: Mapped[int] = mapped_column(Integer())
    submissions_on_time: Mapped[int] = mapped_column(Integer())
    submissions_late: Mapped[int] = mapped_column(Integer())
    submissions_missing: Mapped[int] = mapped_column(Integer())
    attendance_bps: Mapped[int | None] = mapped_column(Integer())
    average_score_bps: Mapped[int | None] = mapped_column(Integer())
    computed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class RiskScore(EarlyWarningRow, Base):
    """An AI prediction with its main factors (`m46_factors_valid`: never health or safeguarding sources); a person
    confirms or dismisses it. Only the review columns are writable by the app role."""

    __tablename__ = "risk_scores"
    __table_args__ = (
        _fk("learner_id", "learners"),
        _fk("reviewed_by_staff_profile_id", "role_profiles"),
        _ref("risk_scores"),
        UniqueConstraint("id", "learner_id", "tenant_id", name="uq_risk_scores_learner_ref"),
        CheckConstraint("ai_generated", name="ai_generated_valid"),
        CheckConstraint("tier IN ('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')", name="tier_valid"),
        CheckConstraint(_text("model_version", 1, 64), name="model_version_valid"),
        CheckConstraint("score_bps BETWEEN 0 AND 10000", name="score_bps_valid"),
        CheckConstraint("level IN ('low', 'medium', 'high')", name="level_valid"),
        CheckConstraint("m46_factors_valid(factors)", name="factors_valid"),
        CheckConstraint("valid_until > computed_at", name="valid_until_valid"),
        CheckConstraint("status IN ('open', 'confirmed', 'dismissed')", name="status_valid"),
        CheckConstraint(
            "(status <> 'open') = (reviewed_by_staff_profile_id IS NOT NULL) "
            "AND (status <> 'open') = (reviewed_at IS NOT NULL)",
            name="review_valid",
        ),
        CheckConstraint("reviewed_at IS NULL OR reviewed_at >= computed_at", name="reviewed_at_valid"),
        CheckConstraint("status <> 'dismissed' OR review_note IS NOT NULL", name="review_note_valid"),
        CheckConstraint(f"review_note IS NULL OR review_note ~ {CIPHER}", name="review_note_encrypted"),
        CheckConstraint("review_key IS NULL OR length(review_key) BETWEEN 1 AND 255", name="review_key_valid"),
        Index("ix_risk_scores_learner", "learner_id"),
    )
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    ai_generated: Mapped[bool] = mapped_column(Boolean())
    tier: Mapped[str] = mapped_column(String(16))
    model_version: Mapped[str] = mapped_column(String(64))
    score_bps: Mapped[int] = mapped_column(Integer())
    level: Mapped[str] = mapped_column(String(8))
    factors: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    computed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    valid_until: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(16))
    reviewed_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    review_note: Mapped[str | None] = mapped_column(Text())
    review_key: Mapped[str | None] = mapped_column(String(255))


class Intervention(EarlyWarningRow, Base):
    """A person's plan to support a learner, with or without a score of the same learner."""

    __tablename__ = "interventions"
    __table_args__ = (
        _fk("learner_id", "learners"),
        _fk("owner_staff_profile_id", "role_profiles"),
        _fk("created_by_staff_profile_id", "role_profiles"),
        ForeignKeyConstraint(
            ["risk_score_id", "learner_id", "tenant_id"],
            ["risk_scores.id", "risk_scores.learner_id", "risk_scores.tenant_id"],
        ),
        _ref("interventions"),
        CheckConstraint(
            "kind IN ('meeting', 'tutoring', 'family_contact', 'learning_plan', 'counselling_referral', 'other')",
            name="kind_valid",
        ),
        CheckConstraint(f"title ~ {CIPHER}", name="title_encrypted"),
        CheckConstraint(f"plan ~ {CIPHER}", name="plan_encrypted"),
        CheckConstraint("status IN ('planned', 'in_progress', 'completed', 'cancelled')", name="status_valid"),
        CheckConstraint("review_on IS NULL OR review_on >= start_on", name="review_on_valid"),
        CheckConstraint("status <> 'completed' OR outcome IS NOT NULL", name="outcome_valid"),
        CheckConstraint(f"outcome IS NULL OR outcome ~ {CIPHER}", name="outcome_encrypted"),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        CheckConstraint("m46_keys_valid(request_keys)", name="request_keys_valid"),
        Index("ix_interventions_learner", "learner_id"),
    )
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    risk_score_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(String(24))
    title: Mapped[str] = mapped_column(Text())
    plan: Mapped[str] = mapped_column(Text())
    owner_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    created_by_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    status: Mapped[str] = mapped_column(String(16))
    start_on: Mapped[date] = mapped_column(Date())
    review_on: Mapped[date | None] = mapped_column(Date())
    outcome: Mapped[str | None] = mapped_column(Text())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    request_keys: Mapped[list[str]] = mapped_column(ARRAY(Text()))
