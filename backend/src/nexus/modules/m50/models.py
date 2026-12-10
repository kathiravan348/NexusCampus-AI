"""Tenant-owned appraisal records. Sensitive text is sealed under tenant_data (D177)."""

from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base
from nexus.modules.m47.models import StaffRow


class AppraisalRow(StaffRow):
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


def _ref(table: str, column: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{table}.id", f"{table}.tenant_id"])


def _short_text(column: str) -> CheckConstraint:
    return CheckConstraint(f"length(btrim({column})) BETWEEN 1 AND 200", name=f"{column}_valid")


def _updated() -> CheckConstraint:
    return CheckConstraint("updated_at >= created_at", name="updated_at_valid")


_FINISHED = "status IN ('completed', 'signed_off')"


class AppraisalCycle(AppraisalRow, Base):
    __tablename__ = "appraisal_cycles"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_appraisal_cycles_ref_tenant"),
        _ref("institutions", "institution_id"),
        _short_text("name"),
        CheckConstraint(
            "ends_on > starts_on AND self_review_due_on BETWEEN starts_on AND ends_on "
            "AND manager_review_due_on BETWEEN self_review_due_on AND ends_on",
            name="dates_valid",
        ),
        CheckConstraint("status IN ('planned', 'open', 'closed')", name="status_valid"),
        _updated(),
    )
    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    name: Mapped[str] = mapped_column(String(200))
    starts_on: Mapped[date] = mapped_column(Date())
    ends_on: Mapped[date] = mapped_column(Date())
    self_review_due_on: Mapped[date] = mapped_column(Date())
    manager_review_due_on: Mapped[date] = mapped_column(Date())
    status: Mapped[str] = mapped_column(String(16))


class StaffGoal(AppraisalRow, Base):
    __tablename__ = "staff_goals"
    __table_args__ = (
        _ref("staff_employments", "staff_employment_id"),
        _ref("appraisal_cycles", "appraisal_cycle_id"),
        _short_text("title"),
        CheckConstraint(
            "status IN ('draft', 'agreed', 'achieved', 'partly_achieved', 'not_achieved', 'dropped')",
            name="status_valid",
        ),
        _updated(),
        Index("ix_staff_goals_employment", "staff_employment_id"),
    )
    staff_employment_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    appraisal_cycle_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    title: Mapped[str] = mapped_column(String(200))
    due_on: Mapped[date | None] = mapped_column(Date())
    status: Mapped[str] = mapped_column(String(16))


class StaffObservation(AppraisalRow, Base):
    __tablename__ = "staff_observations"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_staff_observations_ref_tenant"),
        _ref("role_profiles", "observed_staff_profile_id"),
        _ref("role_profiles", "observer_staff_profile_id"),
        _ref("class_groups", "class_group_id"),
        CheckConstraint("observed_staff_profile_id <> observer_staff_profile_id", name="different_staff"),
        _short_text("focus"),
        CheckConstraint(
            "CASE WHEN jsonb_typeof(ratings) = 'array' THEN jsonb_array_length(ratings) <= 20 "
            "AND jsonb_array_length(ratings) = jsonb_array_length(jsonb_path_query_array(ratings, "
            ' \'strict $[*] ? (@.type() == "object") ? (@.criterion.type() == "string" && '
            '@.criterion like_regex "^.{1,200}$" flag "s" && @.criterion like_regex "[^[:space:]]" && '
            "(@.score == 1 || @.score == 2 || @.score == 3 || @.score == 4) && "
            '!(exists(@.keyvalue() ? (@.key != "criterion" && @.key != "score"))))\', \'{}\', true)) ELSE false END',
            name="ratings_valid",
        ),
        CheckConstraint("comments IS NULL OR comments LIKE 'v1:%'", name="comments_sealed"),
        CheckConstraint("status IN ('draft', 'shared', 'acknowledged')", name="status_valid"),
        CheckConstraint("(status <> 'draft') = (shared_at IS NOT NULL)", name="shared_valid"),
        CheckConstraint(
            "(status = 'acknowledged') = (acknowledged_at IS NOT NULL) "
            "AND (acknowledged_at IS NULL OR acknowledged_at >= shared_at)",
            name="acknowledged_valid",
        ),
        _updated(),
        Index("ix_staff_observations_observed", "observed_staff_profile_id"),
        Index("ix_staff_observations_observer", "observer_staff_profile_id"),
    )
    observed_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    observer_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    class_group_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    focus: Mapped[str] = mapped_column(String(200))
    ratings: Mapped[list[dict[str, str | int]]] = mapped_column(JSONB())
    comments: Mapped[str | None] = mapped_column(String())
    status: Mapped[str] = mapped_column(String(16))
    shared_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AppraisalReview(AppraisalRow, Base):
    __tablename__ = "appraisal_reviews"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_appraisal_reviews_ref_tenant"),
        UniqueConstraint("appraisal_cycle_id", "staff_employment_id"),
        _ref("appraisal_cycles", "appraisal_cycle_id"),
        _ref("staff_employments", "staff_employment_id"),
        _ref("role_profiles", "reviewer_staff_profile_id"),
        CheckConstraint("self_comments IS NULL OR self_comments LIKE 'v1:%'", name="self_comments_sealed"),
        CheckConstraint("manager_comments IS NULL OR manager_comments LIKE 'v1:%'", name="manager_comments_sealed"),
        CheckConstraint(
            "status IN ('not_started', 'self_review', 'manager_review', 'completed', 'signed_off')",
            name="status_valid",
        ),
        CheckConstraint(
            f"overall_rating BETWEEN 1 AND 5 AND overall_rating IS NOT NULL OR "
            f"overall_rating IS NULL AND NOT ({_FINISHED})",
            name="rating_valid",
        ),
        CheckConstraint(f"({_FINISHED}) = (completed_at IS NOT NULL)", name="completed_valid"),
        CheckConstraint(
            "(status = 'signed_off') = (signed_off_at IS NOT NULL) "
            "AND (signed_off_at IS NULL OR signed_off_at >= completed_at)",
            name="signed_off_valid",
        ),
        _updated(),
        Index("ix_appraisal_reviews_employment", "staff_employment_id"),
    )
    appraisal_cycle_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    staff_employment_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    reviewer_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    self_comments: Mapped[str | None] = mapped_column(String())
    manager_comments: Mapped[str | None] = mapped_column(String())
    overall_rating: Mapped[int | None] = mapped_column(Integer())
    status: Mapped[str] = mapped_column(String(16))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    signed_off_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PdCourse(AppraisalRow, Base):
    __tablename__ = "pd_courses"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_pd_courses_ref_tenant"),
        _short_text("title"),
        _short_text("provider"),
        CheckConstraint("mode IN ('in_person', 'online', 'blended')", name="mode_valid"),
        CheckConstraint("hours BETWEEN 1 AND 1000", name="hours_valid"),
        CheckConstraint("ends_on >= starts_on", name="dates_valid"),
        _updated(),
    )
    title: Mapped[str] = mapped_column(String(200))
    provider: Mapped[str] = mapped_column(String(200))
    mode: Mapped[str] = mapped_column(String(16))
    hours: Mapped[int] = mapped_column(Integer())
    starts_on: Mapped[date | None] = mapped_column(Date())
    ends_on: Mapped[date | None] = mapped_column(Date())


class StaffCertification(AppraisalRow, Base):
    __tablename__ = "staff_certifications"
    __table_args__ = (
        _ref("role_profiles", "staff_profile_id"),
        _ref("pd_courses", "pd_course_id"),
        _short_text("name"),
        _short_text("issuer"),
        CheckConstraint("expires_on > issued_on", name="dates_valid"),
        CheckConstraint("length(certificate_file_id) > 0", name="file_id_valid"),
        _updated(),
        Index("ix_staff_certifications_staff", "staff_profile_id"),
    )
    staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    name: Mapped[str] = mapped_column(String(200))
    issuer: Mapped[str] = mapped_column(String(200))
    issued_on: Mapped[date] = mapped_column(Date())
    expires_on: Mapped[date | None] = mapped_column(Date())
    pd_course_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    certificate_file_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))


class AppraisalAiSuggestion(AppraisalRow, Base):
    __tablename__ = "appraisal_ai_suggestions"
    __table_args__ = (
        _ref("staff_observations", "observation_id"),
        _ref("appraisal_reviews", "appraisal_review_id"),
        _ref("role_profiles", "decided_by_staff_profile_id"),
        CheckConstraint("kind IN ('observation_summary', 'pd_suggestion')", name="kind_valid"),
        CheckConstraint("(kind = 'observation_summary') = (observation_id IS NOT NULL)", name="observation_valid"),
        CheckConstraint("(kind = 'pd_suggestion') = (appraisal_review_id IS NOT NULL)", name="review_valid"),
        CheckConstraint("ai_generated", name="ai_generated_valid"),
        CheckConstraint("text LIKE 'v1:%'", name="text_sealed"),
        CheckConstraint(
            "m29_ids_valid(suggested_pd_course_ids, 5) "
            "AND (kind = 'pd_suggestion' OR cardinality(suggested_pd_course_ids) = 0)",
            name="course_ids_valid",
        ),
        CheckConstraint(
            "CASE WHEN jsonb_typeof(reasons) = 'array' THEN jsonb_array_length(reasons) BETWEEN 1 AND 10 "
            'AND NOT jsonb_path_exists(reasons, \'$[*] ? (@.type() != "string" || '
            '!(@ like_regex "^.{0,249}.{1,251}$" flag "s") || !(@ like_regex "[^[:space:]]"))\') ELSE false END',
            name="reasons_valid",
        ),
        CheckConstraint("decision IN ('pending', 'accepted', 'edited', 'rejected')", name="decision_valid"),
        CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL) "
            "AND (decision <> 'pending') = (decided_at IS NOT NULL) "
            "AND (decided_at IS NULL OR decided_at >= created_at)",
            name="decided_valid",
        ),
        _updated(),
        Index("ix_appraisal_ai_suggestions_observation", "observation_id"),
        Index("ix_appraisal_ai_suggestions_review", "appraisal_review_id"),
    )
    kind: Mapped[str] = mapped_column(String(32))
    observation_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    appraisal_review_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    ai_generated: Mapped[bool] = mapped_column(Boolean())
    text: Mapped[str] = mapped_column(String())
    suggested_pd_course_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    reasons: Mapped[list[str]] = mapped_column(JSONB())
    decision: Mapped[str] = mapped_column(String(16))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
