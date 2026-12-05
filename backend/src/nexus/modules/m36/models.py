"""SQLAlchemy mappings for migrations 0049_live_classes and 0069_seal_live_surveys (M36, NEX-287, NEX-340). No join
link, meeting password, provider secret or recording storage key is stored by design."""

from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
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

TIERS = "('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')"


def _fk(column: str, target: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def _ref(table: str) -> UniqueConstraint:
    return UniqueConstraint("id", "tenant_id", name=f"uq_{table}_ref_tenant")


def _sealed(column: str) -> CheckConstraint:
    return CheckConstraint(
        f"{column} IS NULL OR {column} ~ '^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'",
        name=f"{column}_encrypted",
    )


class LiveRow:
    id: Mapped[str] = id_column(primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)


class LiveSession(LiveRow, Base):
    __tablename__ = "live_sessions"
    __table_args__ = (
        _fk("course_space_id", "course_spaces"),
        _fk("timetable_slot_id", "timetable_slots"),
        _fk("scheduled_by_staff_profile_id", "role_profiles"),
        _ref("live_sessions"),
        UniqueConstraint(
            "tenant_id", "scheduled_by_staff_profile_id", "request_key", name="uq_live_sessions_scheduler_key"
        ),
        CheckConstraint("title = btrim(title) AND length(title) BETWEEN 1 AND 200", name="title_valid"),
        CheckConstraint("scheduled_end > scheduled_start", name="scheduled_end_valid"),
        CheckConstraint(
            "cardinality(host_staff_profile_ids) >= 1 AND m29_ids_valid(host_staff_profile_ids, 10)",
            name="hosts_valid",
        ),
        CheckConstraint("provider ~ '^[a-z][a-z0-9_-]{1,31}$'", name="provider_valid"),
        CheckConstraint(
            "external_meeting_id IS NULL OR length(btrim(external_meeting_id)) BETWEEN 1 AND 200",
            name="external_meeting_id_valid",
        ),
        CheckConstraint("status IN ('scheduled', 'live', 'ended', 'cancelled')", name="status_valid"),
        CheckConstraint("(status IN ('live', 'ended')) = (actual_start IS NOT NULL)", name="actual_start_valid"),
        CheckConstraint("(status = 'ended') = (actual_end IS NOT NULL)", name="actual_end_valid"),
        CheckConstraint(
            "actual_end IS NULL OR actual_start IS NULL OR actual_end >= actual_start", name="actual_order_valid"
        ),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        CheckConstraint(
            "(request_key IS NULL) = (scheduled_by_staff_profile_id IS NULL) AND "
            "(request_key IS NULL OR length(request_key) BETWEEN 1 AND 255)",
            name="request_key_valid",
        ),
        Index("ix_live_sessions_space", "course_space_id"),
    )
    course_space_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    title: Mapped[str] = mapped_column(String(200))
    scheduled_start: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    scheduled_end: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    host_staff_profile_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    recording_enabled: Mapped[bool] = mapped_column(Boolean())
    attendance_from_joins: Mapped[bool] = mapped_column(Boolean())
    timetable_slot_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    provider: Mapped[str] = mapped_column(String(32))
    external_meeting_id: Mapped[str | None] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(16))
    actual_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    actual_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Server-only: who scheduled through the API and with which `Idempotency-Key`, for replays after the key window.
    scheduled_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    request_key: Mapped[str | None] = mapped_column(String(255))


class LiveJoin(LiveRow, Base):
    """One person's time in a session: personal data, shown to session staff and to that person only."""

    __tablename__ = "live_joins"
    __table_args__ = (
        _fk("session_id", "live_sessions"),
        _fk("profile_id", "role_profiles"),
        _ref("live_joins"),
        CheckConstraint("role IN ('host', 'participant')", name="role_valid"),
        CheckConstraint("left_at IS NULL OR left_at >= joined_at", name="left_at_valid"),
        CheckConstraint(
            "duration_seconds >= 0 AND (left_at IS NULL OR "
            "duration_seconds <= floor(extract(epoch FROM left_at - joined_at)))",
            name="duration_seconds_valid",
        ),
        Index("ix_live_joins_session", "session_id"),
    )
    session_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    role: Mapped[str] = mapped_column(String(16))
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    left_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    duration_seconds: Mapped[int] = mapped_column(Integer())


class LiveRecording(LiveRow, Base):
    """Recording metadata only: the media itself (and its storage key) never reaches this table."""

    __tablename__ = "live_recordings"
    __table_args__ = (
        _fk("session_id", "live_sessions"),
        _ref("live_recordings"),
        UniqueConstraint("id", "session_id", "tenant_id", name="uq_live_recordings_session_ref"),
        CheckConstraint("status IN ('processing', 'ready', 'failed', 'deleted')", name="status_valid"),
        CheckConstraint("duration_seconds IS NULL OR duration_seconds >= 0", name="duration_seconds_valid"),
        CheckConstraint("size_bytes IS NULL OR size_bytes >= 1", name="size_bytes_valid"),
        CheckConstraint("delete_on >= (created_at AT TIME ZONE 'UTC')::date", name="delete_on_valid"),
        CheckConstraint("notice_shown_to_participants", name="notice_valid"),
        Index("ix_live_recordings_session", "session_id"),
    )
    session_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    status: Mapped[str] = mapped_column(String(16))
    duration_seconds: Mapped[int | None] = mapped_column(Integer())
    size_bytes: Mapped[int | None] = mapped_column(BigInteger())
    delete_on: Mapped[date] = mapped_column(Date())
    visible_to_learners: Mapped[bool] = mapped_column(Boolean())
    notice_shown_to_participants: Mapped[bool] = mapped_column(Boolean())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class LiveSummary(LiveRow, Base):
    """An AI summary (always labelled AI); learners read it only after a person publishes it."""

    __tablename__ = "live_summaries"
    __table_args__ = (
        _fk("session_id", "live_sessions"),
        ForeignKeyConstraint(
            ["recording_id", "session_id", "tenant_id"],
            ["live_recordings.id", "live_recordings.session_id", "live_recordings.tenant_id"],
            name="fk_live_summaries_recording_session",
        ),
        _fk("published_by_staff_profile_id", "role_profiles"),
        _ref("live_summaries"),
        UniqueConstraint("session_id", name="uq_live_summaries_session"),
        CheckConstraint("ai_generated", name="ai_generated_valid"),
        CheckConstraint(f"tier IN {TIERS}", name="tier_valid"),
        CheckConstraint("length(language) BETWEEN 2 AND 35", name="language_valid"),
        _sealed("summary"),
        CheckConstraint(
            "jsonb_typeof(chapters) = 'array' AND jsonb_array_length(chapters) <= 50", name="chapters_valid"
        ),
        CheckConstraint("status IN ('draft', 'published')", name="status_valid"),
        CheckConstraint(
            "(status = 'published') = (published_by_staff_profile_id IS NOT NULL) AND "
            "(status = 'published') = (published_at IS NOT NULL)",
            name="published_valid",
        ),
        CheckConstraint("published_at IS NULL OR published_at >= created_at", name="published_at_valid"),
        CheckConstraint(
            "publish_key IS NULL OR (length(publish_key) BETWEEN 1 AND 255 AND status = 'published')",
            name="publish_key_valid",
        ),
    )
    session_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    recording_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    ai_generated: Mapped[bool] = mapped_column(Boolean())
    tier: Mapped[str] = mapped_column(String(16))
    language: Mapped[str] = mapped_column(String(35))
    summary: Mapped[str] = mapped_column(Text())
    chapters: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    status: Mapped[str] = mapped_column(String(16))
    published_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Server-only: the publisher's `Idempotency-Key`, so their replay returns the stored row after the key window.
    publish_key: Mapped[str | None] = mapped_column(String(255))
