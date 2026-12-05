"""SQLAlchemy mappings for migrations 0048_tutor and 0067_seal_tutor_proctoring (M35, NEX-286, NEX-338). Mastery
records and tutor settings have no `id` on the wire, so their keys are `(learner_id, outcome_id)` and
`(tenant_id, course_space_id)`."""

from datetime import datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    PrimaryKeyConstraint,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base, id_column

TIERS = "('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')"
SAFETY = "('self_harm', 'violence', 'sexual', 'personal_data', 'off_topic', 'academic_integrity')"
LEARNER_ROW = (
    "role = 'learner' AND ai_generated IS NULL AND tier IS NULL AND sources IS NULL AND locale IS NULL AND "
    "blocked IS NULL AND safety_category IS NULL AND feedback IS NULL"
)
TUTOR_ROW = (
    "role = 'tutor' AND ai_generated AND tier IS NOT NULL AND sources IS NOT NULL AND locale IS NOT NULL AND "
    "blocked IS NOT NULL"
)


def _fk(column: str, target: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def _ref(table: str) -> UniqueConstraint:
    return UniqueConstraint("id", "tenant_id", name=f"uq_{table}_ref_tenant")


def _sealed(column: str) -> CheckConstraint:
    return CheckConstraint(
        f"{column} IS NULL OR {column} ~ '^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'",
        name=f"{column}_encrypted",
    )


class TenantRow:
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)


class TutorRow(TenantRow):
    id: Mapped[str] = id_column(primary_key=True)


class MasteryRecord(TenantRow, Base):
    __tablename__ = "mastery_records"
    __table_args__ = (
        PrimaryKeyConstraint("learner_id", "outcome_id", name="pk_mastery_records"),
        _fk("learner_id", "learners"),
        _fk("outcome_id", "outcomes"),
        CheckConstraint("level IN ('not_started', 'emerging', 'developing', 'secure', 'mastered')", name="level_valid"),
        CheckConstraint("score_bps BETWEEN 0 AND 10000", name="score_bps_valid"),
        CheckConstraint("evidence_count >= 0", name="evidence_count_valid"),
        CheckConstraint("(level = 'not_started') = (evidence_count = 0)", name="not_started_valid"),
        CheckConstraint("evidence_count > 0 OR (score_bps = 0 AND last_evidence_at IS NULL)", name="no_evidence_valid"),
        CheckConstraint("evidence_count = 0 OR last_evidence_at IS NOT NULL", name="evidence_time_valid"),
        Index("ix_mastery_records_outcome", "outcome_id"),
    )
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    outcome_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    level: Mapped[str] = mapped_column(String(16))
    score_bps: Mapped[int] = mapped_column(Integer())
    evidence_count: Mapped[int] = mapped_column(Integer())
    last_evidence_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class LearningPath(TutorRow, Base):
    __tablename__ = "learning_paths"
    __table_args__ = (
        _fk("learner_id", "learners"),
        _fk("course_space_id", "course_spaces"),
        _fk("assigned_by_staff_profile_id", "role_profiles"),
        _ref("learning_paths"),
        CheckConstraint("source IN ('teacher', 'adaptive')", name="source_valid"),
        CheckConstraint("status IN ('active', 'paused', 'completed')", name="status_valid"),
        CheckConstraint("(source = 'teacher') = (assigned_by_staff_profile_id IS NOT NULL)", name="assigned_by_valid"),
        CheckConstraint(
            "jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) BETWEEN 1 AND 100", name="steps_valid"
        ),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        Index("ix_learning_paths_learner", "learner_id"),
    )
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    course_space_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    source: Mapped[str] = mapped_column(String(16))
    assigned_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    status: Mapped[str] = mapped_column(String(16))
    steps: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class TutorSettings(TenantRow, Base):
    __tablename__ = "tutor_settings"
    __table_args__ = (
        PrimaryKeyConstraint("tenant_id", "course_space_id", name="pk_tutor_settings"),
        _fk("course_space_id", "course_spaces"),
        _fk("updated_by_staff_profile_id", "role_profiles"),
        CheckConstraint("mode IN ('hints_only', 'explain', 'socratic')", name="mode_valid"),
        CheckConstraint("audience IN ('children', 'teens', 'adults')", name="audience_valid"),
        CheckConstraint("m29_ids_valid(source_content_ids, 200)", name="source_content_ids_valid"),
        CheckConstraint("daily_message_limit BETWEEN 1 AND 200", name="daily_message_limit_valid"),
        CheckConstraint("request_key IS NULL OR length(request_key) BETWEEN 1 AND 255", name="request_key_valid"),
    )
    course_space_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    enabled: Mapped[bool] = mapped_column(Boolean())
    mode: Mapped[str] = mapped_column(String(16))
    audience: Mapped[str] = mapped_column(String(16))
    source_content_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    daily_message_limit: Mapped[int] = mapped_column(Integer())
    transcripts_visible_to_staff: Mapped[bool] = mapped_column(Boolean())
    updated_by_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Server-only: the `Idempotency-Key` of the last save, so the saver's replay returns the stored row.
    request_key: Mapped[str | None] = mapped_column(String(255))


class TutorSession(TutorRow, Base):
    __tablename__ = "tutor_sessions"
    __table_args__ = (
        _fk("learner_id", "learners"),
        _fk("course_space_id", "course_spaces"),
        _fk("consent_id", "consents"),
        _ref("tutor_sessions"),
        CheckConstraint("NOT learner_is_minor OR consent_id IS NOT NULL", name="minor_consent_valid"),
        CheckConstraint("status IN ('open', 'closed')", name="status_valid"),
        CheckConstraint("(status = 'closed') = (ended_at IS NOT NULL)", name="ended_at_valid"),
        CheckConstraint("ended_at IS NULL OR ended_at >= started_at", name="time_order_valid"),
        CheckConstraint("message_count >= 0", name="message_count_valid"),
        Index("ix_tutor_sessions_space", "course_space_id"),
        Index("ix_tutor_sessions_learner", "learner_id"),
    )
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    course_space_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    learner_is_minor: Mapped[bool] = mapped_column(Boolean())
    consent_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    status: Mapped[str] = mapped_column(String(16))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    message_count: Mapped[int] = mapped_column(Integer())
    transcripts_visible_to_staff: Mapped[bool] = mapped_column(Boolean())
    flagged_for_review: Mapped[bool] = mapped_column(Boolean())


class TutorMessage(TutorRow, Base):
    """Message text is a learner's personal data (V-7): served only to permitted staff, never logged or audited."""

    __tablename__ = "tutor_messages"
    __table_args__ = (
        _fk("session_id", "tutor_sessions"),
        _ref("tutor_messages"),
        CheckConstraint("role IN ('learner', 'tutor')", name="role_valid"),
        _sealed("text"),
        CheckConstraint(f"({LEARNER_ROW}) OR ({TUTOR_ROW})", name="role_fields_valid"),
        CheckConstraint(f"tier IS NULL OR tier IN {TIERS}", name="tier_valid"),
        CheckConstraint(f"safety_category IS NULL OR safety_category IN {SAFETY}", name="safety_category_valid"),
        CheckConstraint("feedback IS NULL OR feedback IN ('helpful', 'not_helpful')", name="feedback_valid"),
        CheckConstraint(
            "sources IS NULL OR (jsonb_typeof(sources) = 'array' AND jsonb_array_length(sources) <= 10)",
            name="sources_valid",
        ),
        CheckConstraint("blocked IS NULL OR blocked = (safety_category IS NOT NULL)", name="blocked_valid"),
        CheckConstraint("role <> 'tutor' OR blocked OR jsonb_array_length(sources) >= 1", name="cites_valid"),
        Index("ix_tutor_messages_session", "session_id"),
    )
    session_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    role: Mapped[str] = mapped_column(String(16))
    text: Mapped[str] = mapped_column(Text())
    ai_generated: Mapped[bool | None] = mapped_column(Boolean())
    tier: Mapped[str | None] = mapped_column(String(16))
    sources: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONB())
    locale: Mapped[str | None] = mapped_column(String(35))
    blocked: Mapped[bool | None] = mapped_column(Boolean())
    safety_category: Mapped[str | None] = mapped_column(String(24))
    feedback: Mapped[str | None] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
