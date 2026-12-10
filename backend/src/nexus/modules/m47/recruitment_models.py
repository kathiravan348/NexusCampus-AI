"""SQLAlchemy mappings for migration 0074_recruitment (M47 recruitment, NEX-440).

No date of birth, gender, photo, religion, caste, disability or marital column exists (D140 rule 2). Interview
`notes` hold sealed ciphertext only (`v1:` envelope, `tenant_data` key; V-2, D140 rule 3).
"""

from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base
from nexus.modules.m47.models import StaffRow


def _updated() -> CheckConstraint:
    return CheckConstraint("updated_at >= created_at", name="updated_at_valid")


def _ref(table: str, column: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{table}.id", f"{table}.tenant_id"])


class Updated:
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class JobPost(StaffRow, Updated, Base):
    __tablename__ = "job_posts"
    __table_args__ = (
        _ref("positions", "position_id"),
        UniqueConstraint("id", "tenant_id", name="uq_job_posts_ref_tenant"),
        CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name="title_valid"),
        CheckConstraint("length(btrim(description)) BETWEEN 1 AND 5000", name="description_valid"),
        CheckConstraint("status IN ('draft', 'published', 'closed')", name="status_valid"),
        CheckConstraint("(status <> 'draft') = (published_at IS NOT NULL)", name="published_at_valid"),
        CheckConstraint(
            "jsonb_typeof(channels) = 'array' AND jsonb_array_length(channels) <= 10", name="channels_valid"
        ),
        _updated(),
    )
    position_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text())
    closes_on: Mapped[date] = mapped_column(Date())
    status: Mapped[str] = mapped_column(String(16))
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    channels: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    ai_drafted: Mapped[bool] = mapped_column(Boolean())


class Applicant(StaffRow, Updated, Base):
    __tablename__ = "applicants"
    __table_args__ = (
        _ref("job_posts", "job_post_id"),
        UniqueConstraint("id", "tenant_id", name="uq_applicants_ref_tenant"),
        CheckConstraint("length(btrim(full_name)) BETWEEN 1 AND 200", name="full_name_valid"),
        CheckConstraint("phone IS NULL OR phone ~ '^\\+[1-9][0-9]{6,14}$'", name="phone_valid"),
        CheckConstraint("source IN ('direct', 'channel', 'referral', 'import')", name="source_valid"),
        CheckConstraint(
            "stage IN ('applied', 'screening', 'interview', 'offer', 'hired', 'rejected', 'withdrawn')",
            name="stage_valid",
        ),
        CheckConstraint(
            "rejection_reason IN ('not_qualified', 'position_filled', 'failed_interview', 'other')",
            name="rejection_reason_valid",
        ),
        CheckConstraint("(stage = 'rejected') = (rejection_reason IS NOT NULL)", name="rejection_iff_rejected"),
        CheckConstraint("cv IS NULL OR jsonb_typeof(cv) = 'object'", name="cv_valid"),
        _updated(),
        Index("ix_applicants_job_post", "job_post_id"),
    )
    job_post_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    full_name: Mapped[str] = mapped_column(String(200))
    email: Mapped[str] = mapped_column(String(320))
    phone: Mapped[str | None] = mapped_column(String(16))
    source: Mapped[str] = mapped_column(String(16))
    stage: Mapped[str] = mapped_column(String(16))
    rejection_reason: Mapped[str | None] = mapped_column(String(24))
    cv: Mapped[dict[str, Any] | None] = mapped_column(JSONB())
    retain_until: Mapped[date] = mapped_column(Date())


class CvScreeningSuggestion(StaffRow, Base):
    __tablename__ = "cv_screening_suggestions"
    __table_args__ = (
        _ref("applicants", "applicant_id"),
        _ref("role_profiles", "decided_by_staff_profile_id"),
        CheckConstraint("ai_generated", name="ai_generated_valid"),
        CheckConstraint("match_band IN ('strong', 'partial', 'weak')", name="match_band_valid"),
        CheckConstraint(
            "jsonb_typeof(reasons) = 'array' AND jsonb_array_length(reasons) BETWEEN 1 AND 10", name="reasons_valid"
        ),
        CheckConstraint("decision IN ('pending', 'accepted', 'overridden')", name="decision_valid"),
        CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL) "
            "AND (decision <> 'pending') = (decided_at IS NOT NULL)",
            name="decided_valid",
        ),
        CheckConstraint("decided_at IS NULL OR decided_at >= created_at", name="decided_at_valid"),
        Index("ix_cv_screening_suggestions_applicant", "applicant_id"),
    )
    applicant_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    ai_generated: Mapped[bool] = mapped_column(Boolean())
    match_band: Mapped[str] = mapped_column(String(16))
    reasons: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    bias_check_passed: Mapped[bool] = mapped_column(Boolean())
    decision: Mapped[str] = mapped_column(String(16))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Interview(StaffRow, Updated, Base):
    __tablename__ = "interviews"
    __table_args__ = (
        _ref("applicants", "applicant_id"),
        CheckConstraint("duration_minutes BETWEEN 15 AND 480", name="duration_valid"),
        CheckConstraint("mode IN ('in_person', 'video', 'phone')", name="mode_valid"),
        CheckConstraint(
            "cardinality(panel_staff_profile_ids) >= 1 AND m29_ids_valid(panel_staff_profile_ids, 10)",
            name="panel_valid",
        ),
        CheckConstraint("status IN ('scheduled', 'done', 'cancelled', 'no_show')", name="status_valid"),
        CheckConstraint(
            "jsonb_typeof(scores) = 'array' AND jsonb_array_length(scores) <= 20 "
            "AND (status = 'done' OR jsonb_array_length(scores) = 0)",
            name="scores_valid",
        ),
        CheckConstraint("recommendation IN ('hire', 'hold', 'reject')", name="recommendation_valid"),
        CheckConstraint("(status = 'done') = (recommendation IS NOT NULL)", name="recommendation_iff_done"),
        CheckConstraint("notes IS NULL OR notes LIKE 'v1:%'", name="notes_sealed"),
        _updated(),
        Index("ix_interviews_applicant", "applicant_id"),
    )
    applicant_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    scheduled_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    duration_minutes: Mapped[int] = mapped_column(Integer())
    mode: Mapped[str] = mapped_column(String(16))
    panel_staff_profile_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    status: Mapped[str] = mapped_column(String(16))
    scores: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    recommendation: Mapped[str | None] = mapped_column(String(16))
    notes: Mapped[str | None] = mapped_column(Text())


class Offer(StaffRow, Updated, Base):
    __tablename__ = "offers"
    __table_args__ = (
        _ref("applicants", "applicant_id"),
        _ref("positions", "position_id"),
        CheckConstraint("annual_salary >= 1", name="annual_salary_valid"),
        CheckConstraint("currency ~ '^[A-Z]{3}$'", name="currency_valid"),
        CheckConstraint("status IN ('draft', 'sent', 'accepted', 'declined', 'withdrawn')", name="status_valid"),
        CheckConstraint("(status <> 'draft') = (sent_at IS NOT NULL)", name="sent_at_valid"),
        CheckConstraint("(status IN ('accepted', 'declined')) = (responded_at IS NOT NULL)", name="responded_valid"),
        CheckConstraint("responded_at IS NULL OR sent_at IS NULL OR responded_at >= sent_at", name="response_order"),
        _updated(),
        Index("ix_offers_applicant", "applicant_id"),
    )
    applicant_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    position_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    start_date: Mapped[date] = mapped_column(Date())
    annual_salary: Mapped[int] = mapped_column(BigInteger())
    currency: Mapped[str] = mapped_column(String(3))
    status: Mapped[str] = mapped_column(String(16))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
