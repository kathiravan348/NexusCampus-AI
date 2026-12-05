"""SQLAlchemy mappings for migrations 0047_proctoring and 0067_seal_tutor_proctoring (M34, NEX-285, NEX-338). No
biometric column exists by design."""

from datetime import date, datetime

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
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base, id_column

DECIDED = "identity_result IN ('verified', 'not_verified')"
REVIEWED = "review <> 'pending'"


def _fk(column: str, target: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def _ref(table: str) -> UniqueConstraint:
    return UniqueConstraint("id", "tenant_id", name=f"uq_{table}_ref_tenant")


def _sealed(column: str) -> CheckConstraint:
    return CheckConstraint(
        f"{column} IS NULL OR {column} ~ '^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'",
        name=f"{column}_encrypted",
    )


class ProctoringRow:
    id: Mapped[str] = id_column(primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)


class ProctoringSettings(ProctoringRow, Base):
    __tablename__ = "proctoring_settings"
    __table_args__ = (
        _fk("test_id", "online_tests"),
        _fk("updated_by_staff_profile_id", "role_profiles"),
        _ref("proctoring_settings"),
        UniqueConstraint("tenant_id", "test_id", name="uq_proctoring_settings_tenant_test"),
        CheckConstraint("provider ~ '^[a-z][a-z0-9_-]{1,31}$'", name="provider_valid"),
        CheckConstraint(
            "identity_check IN ('none', 'staff_photo_match', 'id_document_view')", name="identity_check_valid"
        ),
        CheckConstraint("recording IN ('none', 'screen', 'screen_and_camera')", name="recording_valid"),
        CheckConstraint(
            "(recording <> 'none') = (retention_days IS NOT NULL) AND "
            "(retention_days IS NULL OR retention_days BETWEEN 1 AND 365)",
            name="retention_days_valid",
        ),
        CheckConstraint("NOT ai_flagging OR recording <> 'none'", name="ai_flagging_valid"),
        CheckConstraint("length(btrim(notice_version)) BETWEEN 1 AND 32", name="notice_version_valid"),
    )
    test_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    provider: Mapped[str] = mapped_column(String(32))
    identity_check: Mapped[str] = mapped_column(String(24))
    browser_lock: Mapped[bool] = mapped_column(Boolean())
    recording: Mapped[str] = mapped_column(String(24))
    retention_days: Mapped[int | None] = mapped_column(Integer())
    ai_flagging: Mapped[bool] = mapped_column(Boolean())
    notice_version: Mapped[str] = mapped_column(String(32))
    updated_by_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class ProctoringSession(ProctoringRow, Base):
    __tablename__ = "proctoring_sessions"
    __table_args__ = (
        _fk("test_id", "online_tests"),
        _fk("attempt_id", "test_attempts"),
        _fk("learner_id", "learners"),
        _fk("identity_checked_by_staff_profile_id", "role_profiles"),
        _ref("proctoring_sessions"),
        UniqueConstraint("attempt_id", name="uq_proctoring_sessions_attempt"),
        CheckConstraint("status IN ('waiting', 'in_progress', 'ended')", name="status_valid"),
        CheckConstraint("length(btrim(notice_version)) BETWEEN 1 AND 32", name="notice_version_valid"),
        CheckConstraint("(status <> 'waiting') = (notice_accepted_at IS NOT NULL)", name="notice_accepted_valid"),
        CheckConstraint(
            "identity_result IN ('not_required', 'pending', 'verified', 'not_verified')", name="identity_result_valid"
        ),
        CheckConstraint(
            f"({DECIDED}) = (identity_checked_by_staff_profile_id IS NOT NULL) AND "
            f"({DECIDED}) = (identity_checked_at IS NOT NULL)",
            name="identity_decided_valid",
        ),
        CheckConstraint("(status <> 'waiting') = (started_at IS NOT NULL)", name="started_at_valid"),
        CheckConstraint("(status = 'ended') = (ended_at IS NOT NULL)", name="ended_at_valid"),
        CheckConstraint("started_at IS NULL OR ended_at IS NULL OR ended_at >= started_at", name="time_order_valid"),
        CheckConstraint(
            "identity_key IS NULL OR (length(identity_key) BETWEEN 1 AND 255 AND "
            "identity_checked_by_staff_profile_id IS NOT NULL)",
            name="identity_key_valid",
        ),
        Index("ix_proctoring_sessions_test", "test_id"),
        Index("ix_proctoring_sessions_learner", "learner_id"),
    )
    test_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    attempt_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    status: Mapped[str] = mapped_column(String(16))
    notice_version: Mapped[str] = mapped_column(String(32))
    notice_accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    identity_result: Mapped[str] = mapped_column(String(16))
    identity_checked_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    identity_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Server-only: the `Idempotency-Key` of the identity decision, so the decider's replay returns the stored row.
    identity_key: Mapped[str | None] = mapped_column(String(255))


class RecordingSegment(ProctoringRow, Base):
    """Metadata only: no storage key or URL is ever stored here."""

    __tablename__ = "recording_segments"
    __table_args__ = (
        _fk("session_id", "proctoring_sessions"),
        _ref("recording_segments"),
        CheckConstraint("kind IN ('screen', 'camera')", name="kind_valid"),
        CheckConstraint("ended_at > started_at", name="time_order_valid"),
        CheckConstraint("size_bytes BETWEEN 1 AND 10000000000", name="size_bytes_valid"),
        CheckConstraint("delete_on >= (started_at AT TIME ZONE 'UTC')::date", name="delete_on_valid"),
        Index("ix_recording_segments_session", "session_id"),
    )
    session_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(String(16))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    size_bytes: Mapped[int] = mapped_column(BigInteger())
    delete_on: Mapped[date] = mapped_column(Date())


class ProctoringFlag(ProctoringRow, Base):
    __tablename__ = "proctoring_flags"
    __table_args__ = (
        _fk("session_id", "proctoring_sessions"),
        _fk("reviewed_by_staff_profile_id", "role_profiles"),
        _ref("proctoring_flags"),
        CheckConstraint(
            "kind IN ('tab_switch', 'window_blur', 'copy_paste', 'device_disconnected', 'no_person_visible', "
            "'another_person_visible', 'other_voices', 'other')",
            name="kind_valid",
        ),
        CheckConstraint("source IN ('browser', 'ai', 'staff')", name="source_valid"),
        CheckConstraint("ai_generated = (source = 'ai')", name="ai_generated_valid"),
        CheckConstraint(
            "(source = 'ai') = (confidence_bps IS NOT NULL) AND "
            "(confidence_bps IS NULL OR confidence_bps BETWEEN 0 AND 10000)",
            name="confidence_bps_valid",
        ),
        _sealed("reason"),
        CheckConstraint("offset_seconds >= 0", name="offset_seconds_valid"),
        CheckConstraint("review IN ('pending', 'dismissed', 'upheld')", name="review_valid"),
        CheckConstraint(
            f"({REVIEWED}) = (reviewed_by_staff_profile_id IS NOT NULL) AND ({REVIEWED}) = (reviewed_at IS NOT NULL)",
            name="reviewed_valid",
        ),
        CheckConstraint("reviewed_at IS NULL OR reviewed_at >= occurred_at", name="reviewed_at_order_valid"),
        _sealed("review_note"),
        CheckConstraint("review <> 'upheld' OR review_note IS NOT NULL", name="upheld_note_valid"),
        CheckConstraint(
            "decision_key IS NULL OR (length(decision_key) BETWEEN 1 AND 255 AND "
            "reviewed_by_staff_profile_id IS NOT NULL)",
            name="decision_key_valid",
        ),
        Index("ix_proctoring_flags_session", "session_id"),
    )
    session_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(String(32))
    source: Mapped[str] = mapped_column(String(16))
    ai_generated: Mapped[bool] = mapped_column(Boolean())
    confidence_bps: Mapped[int | None] = mapped_column(Integer())
    reason: Mapped[str] = mapped_column(Text())
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    offset_seconds: Mapped[int] = mapped_column(Integer())
    review: Mapped[str] = mapped_column(String(16))
    reviewed_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    review_note: Mapped[str | None] = mapped_column(Text())
    # Server-only: the `Idempotency-Key` of the review, so the reviewer's replay returns the stored row.
    decision_key: Mapped[str | None] = mapped_column(String(255))
