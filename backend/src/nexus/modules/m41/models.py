"""M41 tenant records. Replay metadata is server-only."""

from datetime import date, datetime
from uuid import UUID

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
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base, id_column


def _fk(column: str, target: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def _encrypted(column: str) -> CheckConstraint:
    return CheckConstraint(
        f"{column} IS NULL OR {column} ~ '^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'",
        name=f"{column}_encrypted",
    )


class SessionCourseRow:
    id: Mapped[str] = id_column(primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)


class CatalogueCourse(SessionCourseRow, Base):
    __tablename__ = "catalogue_courses"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_catalogue_courses_ref_tenant"),
        _fk("institution_id", "institutions"),
        _fk("program_id", "programs"),
        CheckConstraint("code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'", name="code_valid"),
        CheckConstraint("name = btrim(name) AND length(name) > 0", name="name_valid"),
        CheckConstraint("delivery_mode IN ('in_person', 'online', 'hybrid')", name="delivery_valid"),
        CheckConstraint("session_minutes BETWEEN 15 AND 480", name="minutes_valid"),
        CheckConstraint(
            "age_min BETWEEN 0 AND 120 AND age_max BETWEEN 0 AND 120 AND (age_min IS NULL OR "
            "age_max IS NULL OR age_min <= age_max)",
            name="ages_valid",
        ),
        CheckConstraint("status IN ('draft', 'active', 'retired')", name="status_valid"),
        CheckConstraint("updated_at >= created_at", name="timestamps_valid"),
    )
    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    code: Mapped[str] = mapped_column(String(32))
    name: Mapped[str] = mapped_column(String(200))
    program_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    delivery_mode: Mapped[str] = mapped_column(String(12))
    session_minutes: Mapped[int] = mapped_column(Integer)
    age_min: Mapped[int | None] = mapped_column(Integer)
    age_max: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(12))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class SessionPack(SessionCourseRow, Base):
    __tablename__ = "session_packs"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_session_packs_ref_tenant"),
        _fk("course_id", "catalogue_courses"),
        CheckConstraint("name = btrim(name) AND length(name) > 0", name="name_valid"),
        CheckConstraint("sessions BETWEEN 1 AND 200 AND (NOT trial OR sessions <= 2)", name="sessions_valid"),
        CheckConstraint("validity_days BETWEEN 1 AND 730", name="validity_valid"),
        CheckConstraint("price BETWEEN 0 AND 9007199254740991 AND currency ~ '^[A-Z]{3}$'", name="price_valid"),
    )
    course_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    name: Mapped[str] = mapped_column(String(200))
    sessions: Mapped[int] = mapped_column(Integer)
    validity_days: Mapped[int] = mapped_column(Integer)
    price: Mapped[int] = mapped_column(BigInteger)
    currency: Mapped[str] = mapped_column(String(3))
    trial: Mapped[bool] = mapped_column(Boolean)
    active: Mapped[bool] = mapped_column(Boolean)


class PackPurchase(SessionCourseRow, Base):
    __tablename__ = "pack_purchases"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_pack_purchases_ref_tenant"),
        _fk("pack_id", "session_packs"),
        _fk("learner_id", "learners"),
        _fk("fee_invoice_id", "fee_invoices"),
        _fk("request_user_id", "users"),
        CheckConstraint(
            "sessions_total BETWEEN 1 AND 200 AND sessions_used BETWEEN 0 AND sessions_total", name="counts_valid"
        ),
        CheckConstraint(
            "status IN ('active', 'exhausted', 'expired', 'refunded') AND (status = 'exhausted') = "
            "(sessions_used = sessions_total)",
            name="status_valid",
        ),
        CheckConstraint("expires_on >= (purchased_at AT TIME ZONE 'UTC')::date", name="expiry_valid"),
        CheckConstraint(
            "(request_user_id IS NULL) = (request_key IS NULL) AND (request_key IS NULL OR length(request_key) > 0)",
            name="request_key_valid",
        ),
        UniqueConstraint("fee_invoice_id", name="uq_pack_purchases_invoice"),
        UniqueConstraint("tenant_id", "request_user_id", "request_key", name="uq_pack_purchases_request"),
        Index("ix_pack_purchases_learner_id", "tenant_id", "learner_id"),
    )
    pack_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    purchased_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_on: Mapped[date] = mapped_column(Date)
    sessions_total: Mapped[int] = mapped_column(Integer)
    sessions_used: Mapped[int] = mapped_column(Integer)
    fee_invoice_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    status: Mapped[str] = mapped_column(String(12))
    request_user_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    request_key: Mapped[str | None] = mapped_column(String(255))


class ClassSession(SessionCourseRow, Base):
    __tablename__ = "class_sessions"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_class_sessions_ref_tenant"),
        _fk("course_id", "catalogue_courses"),
        _fk("staff_profile_id", "role_profiles"),
        _fk("room_id", "rooms"),
        _fk("live_session_id", "live_sessions"),
        CheckConstraint("kind IN ('regular', 'trial', 'make_up')", name="kind_valid"),
        CheckConstraint("ends_at > starts_at", name="times_valid"),
        CheckConstraint("capacity BETWEEN 1 AND 500", name="capacity_valid"),
        CheckConstraint("status IN ('scheduled', 'done', 'cancelled')", name="status_valid"),
        Index("ix_class_sessions_starts_at", "tenant_id", "starts_at"),
    )
    course_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(String(8))
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    room_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    live_session_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    capacity: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(12))


class SessionBooking(SessionCourseRow, Base):
    __tablename__ = "session_bookings"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_session_bookings_ref_tenant"),
        _fk("session_id", "class_sessions"),
        _fk("learner_id", "learners"),
        _fk("purchase_id", "pack_purchases"),
        _fk("make_up_for_booking_id", "session_bookings"),
        _fk("request_user_id", "users"),
        _fk("cancel_user_id", "users"),
        CheckConstraint(
            "status IN ('booked', 'attended', 'no_show', 'cancelled_by_learner', 'cancelled_by_institution')",
            name="status_valid",
        ),
        CheckConstraint(
            "NOT deducts_session OR (status <> 'cancelled_by_institution' AND make_up_for_booking_id IS NULL)",
            name="deduction_valid",
        ),
        CheckConstraint("make_up_for_booking_id IS DISTINCT FROM id", name="make_up_valid"),
        CheckConstraint(
            "(request_user_id IS NULL) = (request_key IS NULL) AND (request_key IS NULL OR length(request_key) > 0)",
            name="request_key_valid",
        ),
        CheckConstraint(
            "(cancel_user_id IS NULL) = (cancel_request_key IS NULL) AND (cancel_request_key IS "
            "NULL OR (length(cancel_request_key) > 0 AND status IN ('cancelled_by_learner', "
            "'cancelled_by_institution')))",
            name="cancel_key_valid",
        ),
        UniqueConstraint("tenant_id", "client_id", name="uq_session_bookings_client"),
        UniqueConstraint("tenant_id", "request_user_id", "request_key", name="uq_session_bookings_request"),
        Index("ix_session_bookings_session_id", "tenant_id", "session_id"),
        Index("ix_session_bookings_make_up_for_booking_id", "tenant_id", "make_up_for_booking_id"),
    )
    session_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    purchase_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    status: Mapped[str] = mapped_column(String(24))
    deducts_session: Mapped[bool] = mapped_column(Boolean)
    make_up_for_booking_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    client_id: Mapped[UUID] = mapped_column(Uuid)
    device_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    booked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    request_user_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    request_key: Mapped[str | None] = mapped_column(String(255))
    cancel_user_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    cancel_request_key: Mapped[str | None] = mapped_column(String(255))


class LevelExam(SessionCourseRow, Base):
    __tablename__ = "level_exams"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_level_exams_ref_tenant"),
        _fk("course_id", "catalogue_courses"),
        _fk("learner_id", "learners"),
        _fk("examiner_staff_profile_id", "role_profiles"),
        CheckConstraint("level BETWEEN 1 AND 50", name="level_valid"),
        CheckConstraint("external_board = btrim(external_board) AND length(external_board) > 0", name="board_valid"),
        CheckConstraint("result IN ('pending', 'pass', 'merit', 'distinction', 'fail')", name="result_valid"),
        CheckConstraint("credential_id IS NULL OR result IN ('pass', 'merit', 'distinction')", name="credential_valid"),
        Index("ix_level_exams_learner_id", "tenant_id", "learner_id"),
    )
    course_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    level: Mapped[int] = mapped_column(Integer)
    exam_date: Mapped[date] = mapped_column(Date)
    external_board: Mapped[str | None] = mapped_column(String(100))
    examiner_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    result: Mapped[str] = mapped_column(String(12))
    credential_id: Mapped[UUID | None] = mapped_column(Uuid)


class PracticeFeedback(SessionCourseRow, Base):
    __tablename__ = "practice_feedback"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_practice_feedback_ref_tenant"),
        _fk("learner_id", "learners"),
        _fk("course_id", "catalogue_courses"),
        _fk("media_item_id", "media_items"),
        _fk("shared_by_staff_profile_id", "role_profiles"),
        CheckConstraint("ai_generated", name="ai_valid"),
        CheckConstraint("tier IN ('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')", name="tier_valid"),
        _encrypted("feedback"),
        _encrypted("focus_points"),
        CheckConstraint("status IN ('draft', 'shared')", name="status_valid"),
        CheckConstraint(
            "(status = 'shared') = (shared_by_staff_profile_id IS NOT NULL) AND (status = 'shared') "
            "= (shared_at IS NOT NULL)",
            name="sharing_valid",
        ),
        Index("ix_practice_feedback_learner_id", "tenant_id", "learner_id"),
    )
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    course_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    media_item_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    ai_generated: Mapped[bool] = mapped_column(Boolean)
    tier: Mapped[str] = mapped_column(String(12))
    feedback: Mapped[str] = mapped_column(Text())
    focus_points: Mapped[str] = mapped_column(Text())
    status: Mapped[str] = mapped_column(String(8))
    shared_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    shared_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
