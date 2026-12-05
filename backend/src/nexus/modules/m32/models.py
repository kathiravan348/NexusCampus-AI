"""SQLAlchemy mappings for migrations 0044_assignments and 0068_seal_courses_assignments (M32, NEX-283, NEX-339)."""

from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy import text as sa_text
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base, id_column

UUID_REGEX = "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"


def _ids(column: str, limit: int) -> CheckConstraint:
    return CheckConstraint(f"m29_ids_valid({column}, {limit})", name=f"{column}_valid")


def _fk(column: str, target: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def _sealed(column: str) -> CheckConstraint:
    return CheckConstraint(
        f"{column} IS NULL OR {column} ~ '^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'",
        name=f"{column}_encrypted",
    )


class AssignmentRow:
    id: Mapped[str] = id_column(primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)


class Assignment(AssignmentRow, Base):
    __tablename__ = "assignments"
    __table_args__ = (
        _fk("course_space_id", "course_spaces"),
        _fk("assessment_id", "assessments"),
        _fk("rubric_id", "rubrics"),
        _fk("created_by_staff_profile_id", "role_profiles"),
        UniqueConstraint("id", "tenant_id", name="uq_assignments_ref_tenant"),
        CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name="title_valid"),
        CheckConstraint("length(instructions) <= 10000", name="instructions_valid"),
        _ids("outcome_ids", 20),
        CheckConstraint(
            "max_marks IS NULL OR (max_marks BETWEEN 1 AND 1000 AND max_marks * 2 = trunc(max_marks * 2))",
            name="max_marks_valid",
        ),
        CheckConstraint(
            "cardinality(submission_kinds) BETWEEN 1 AND 5 AND "
            "submission_kinds <@ ARRAY['text', 'file', 'audio', 'photo', 'link']::varchar[] AND "
            "m29_ids_valid(submission_kinds, 5)",
            name="submission_kinds_valid",
        ),
        CheckConstraint("due_at > open_at", name="due_after_open"),
        CheckConstraint("late_until IS NULL OR late_until >= due_at", name="late_until_valid"),
        CheckConstraint(
            "peer_review IS NULL OR (jsonb_typeof(peer_review) = 'object' AND "
            "jsonb_typeof(peer_review->'reviewsPerSubmission') = 'number' AND "
            "jsonb_typeof(peer_review->'anonymous') = 'boolean' AND "
            "jsonb_typeof(peer_review->'dueAt') = 'string')",
            name="peer_review_valid",
        ),
        CheckConstraint("status IN ('draft', 'published', 'closed', 'archived')", name="status_valid"),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        Index("ix_assignments_space", "course_space_id"),
    )
    course_space_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    title: Mapped[str] = mapped_column(String(200))
    instructions: Mapped[str] = mapped_column(Text())
    outcome_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    assessment_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    rubric_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    max_marks: Mapped[Decimal | None] = mapped_column(Numeric(7, 1))
    submission_kinds: Mapped[list[str]] = mapped_column(ARRAY(String(16)))
    open_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    late_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    group_work: Mapped[bool] = mapped_column(Boolean())
    peer_review: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    originality_check: Mapped[bool] = mapped_column(Boolean())
    status: Mapped[str] = mapped_column(String(16))
    created_by_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=sa_text("now()"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=sa_text("now()"))


class AssignmentSubmission(AssignmentRow, Base):
    __tablename__ = "assignment_submissions"
    __table_args__ = (
        _fk("assignment_id", "assignments"),
        _fk("learner_id", "learners"),
        UniqueConstraint("id", "tenant_id", name="uq_assignment_submissions_ref_tenant"),
        UniqueConstraint("assignment_id", "learner_id", "attempt", name="uq_assignment_submissions_attempt"),
        UniqueConstraint("assignment_id", "learner_id", "client_id", name="uq_assignment_submissions_learner_client"),
        _ids("group_learner_ids", 10),
        CheckConstraint("NOT (learner_id = ANY(group_learner_ids))", name="group_excludes_learner"),
        CheckConstraint("attempt >= 1", name="attempt_positive"),
        CheckConstraint(
            "status IN ('draft', 'submitted', 'late', 'returned', 'resubmission_requested')", name="status_valid"
        ),
        _sealed("text"),
        CheckConstraint("jsonb_typeof(files) = 'array' AND jsonb_array_length(files) <= 10", name="files_valid"),
        CheckConstraint("link_url IS NULL OR link_url ~ '^https://'", name="link_url_https"),
        CheckConstraint("(status = 'draft') = (submitted_at IS NULL)", name="submitted_at_valid"),
        CheckConstraint(
            "status = 'draft' OR (text IS NOT NULL AND text ~ '\\S') OR jsonb_array_length(files) > 0 "
            "OR link_url IS NOT NULL",
            name="content_present",
        ),
        CheckConstraint(f"client_id ~ '{UUID_REGEX}'", name="client_id_valid"),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        Index("ix_assignment_submissions_assignment", "assignment_id"),
        Index("ix_assignment_submissions_learner", "learner_id"),
    )
    assignment_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    group_learner_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    attempt: Mapped[int] = mapped_column(Integer())
    status: Mapped[str] = mapped_column(String(24))
    text: Mapped[str | None] = mapped_column(Text())
    files: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    link_url: Mapped[str | None] = mapped_column(Text())
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    client_id: Mapped[str] = mapped_column(String(36))
    device_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=sa_text("now()"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=sa_text("now()"))


class SubmissionFeedback(AssignmentRow, Base):
    __tablename__ = "submission_feedback"
    __table_args__ = (
        _fk("submission_id", "assignment_submissions"),
        _fk("marked_by_staff_profile_id", "role_profiles"),
        CheckConstraint("marks IS NULL OR (marks >= 0 AND marks * 2 = trunc(marks * 2))", name="marks_valid"),
        CheckConstraint("rubric_scores IS NULL OR jsonb_typeof(rubric_scores) = 'object'", name="rubric_scores_valid"),
        _sealed("comment"),
        CheckConstraint("released_at IS NULL OR released_at >= marked_at", name="released_at_valid"),
        Index("ix_submission_feedback_submission", "submission_id"),
    )
    submission_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    marks: Mapped[Decimal | None] = mapped_column(Numeric(7, 1))
    rubric_scores: Mapped[dict[str, int] | None] = mapped_column(JSONB(none_as_null=True))
    comment: Mapped[str | None] = mapped_column(Text())
    marked_by_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    marked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    released_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AiMarkingSuggestion(AssignmentRow, Base):
    __tablename__ = "ai_marking_suggestions"
    __table_args__ = (
        _fk("submission_id", "assignment_submissions"),
        _fk("decided_by_staff_profile_id", "role_profiles"),
        CheckConstraint("ai_generated IS TRUE", name="ai_generated_true"),
        CheckConstraint("tier IN ('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')", name="tier_valid"),
        CheckConstraint(
            "suggested_marks IS NULL OR (suggested_marks >= 0 AND suggested_marks * 2 = trunc(suggested_marks * 2))",
            name="suggested_marks_valid",
        ),
        CheckConstraint(
            "suggested_rubric_scores IS NULL OR jsonb_typeof(suggested_rubric_scores) = 'object'",
            name="suggested_rubric_scores_valid",
        ),
        CheckConstraint(
            "cardinality(reasons) BETWEEN 1 AND 10 AND coalesce(array_ndims(reasons), 1) = 1", name="reasons_valid"
        ),
        CheckConstraint("decision IN ('pending', 'accepted', 'edited', 'rejected')", name="decision_valid"),
        CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL) AND "
            "(decision <> 'pending') = (decided_at IS NOT NULL)",
            name="decision_fields_valid",
        ),
        CheckConstraint("decided_at IS NULL OR decided_at >= created_at", name="decided_at_valid"),
        Index("ix_ai_marking_suggestions_submission", "submission_id"),
    )
    submission_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    ai_generated: Mapped[bool] = mapped_column(Boolean())
    tier: Mapped[str] = mapped_column(String(16))
    suggested_marks: Mapped[Decimal | None] = mapped_column(Numeric(7, 1))
    suggested_rubric_scores: Mapped[dict[str, int] | None] = mapped_column(JSONB(none_as_null=True))
    reasons: Mapped[list[str]] = mapped_column(ARRAY(Text()))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=sa_text("now()"))
    decision: Mapped[str] = mapped_column(String(16))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PeerReview(AssignmentRow, Base):
    __tablename__ = "peer_reviews"
    __table_args__ = (
        _fk("assignment_id", "assignments"),
        _fk("submission_id", "assignment_submissions"),
        _fk("reviewer_learner_id", "learners"),
        CheckConstraint("status IN ('assigned', 'submitted')", name="status_valid"),
        CheckConstraint("rubric_scores IS NULL OR jsonb_typeof(rubric_scores) = 'object'", name="rubric_scores_valid"),
        _sealed("comment"),
        CheckConstraint("(status = 'submitted') = (submitted_at IS NOT NULL)", name="submitted_at_valid"),
        Index("ix_peer_reviews_submission", "submission_id"),
    )
    assignment_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    submission_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    reviewer_learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    anonymous: Mapped[bool] = mapped_column(Boolean())
    status: Mapped[str] = mapped_column(String(16))
    rubric_scores: Mapped[dict[str, int] | None] = mapped_column(JSONB(none_as_null=True))
    comment: Mapped[str | None] = mapped_column(Text())
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class OriginalitySignal(AssignmentRow, Base):
    __tablename__ = "originality_signals"
    __table_args__ = (
        _fk("submission_id", "assignment_submissions"),
        CheckConstraint("provider ~ '^[a-z][a-z0-9_-]{1,31}$'", name="provider_valid"),
        CheckConstraint("status IN ('pending', 'ready', 'failed', 'not_configured')", name="status_valid"),
        CheckConstraint("similarity_bps IS NULL OR similarity_bps BETWEEN 0 AND 10000", name="similarity_bps_range"),
        CheckConstraint("(status = 'ready') = (similarity_bps IS NOT NULL)", name="similarity_bps_status_valid"),
        CheckConstraint(
            "external_id IS NULL OR length(btrim(external_id)) BETWEEN 1 AND 200", name="external_id_valid"
        ),
        CheckConstraint("(status IN ('ready', 'failed')) = (checked_at IS NOT NULL)", name="checked_at_valid"),
        Index("ix_originality_signals_submission", "submission_id"),
    )
    submission_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    provider: Mapped[str] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(16))
    similarity_bps: Mapped[int | None] = mapped_column(Integer())
    external_id: Mapped[str | None] = mapped_column(String(200))
    checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
