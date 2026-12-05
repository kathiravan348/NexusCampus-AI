"""SQLAlchemy mappings for migrations 0045_online_tests (M33, NEX-284) and 0046_test_attempt_writes (NEX-303)."""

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
from sqlalchemy.dialects.postgresql import ARRAY, DOUBLE_PRECISION, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base, id_column

UUID_REGEX = "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"


def _ids(column: str, limit: int) -> CheckConstraint:
    return CheckConstraint(f"m29_ids_valid({column}, {limit})", name=f"{column}_valid")


def _fk(column: str, target: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


class OnlineTestRow:
    id: Mapped[str] = id_column(primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)


class QuestionBank(OnlineTestRow, Base):
    __tablename__ = "question_banks"
    __table_args__ = (
        _fk("institution_id", "institutions"),
        UniqueConstraint("id", "tenant_id", name="uq_question_banks_ref_tenant"),
        CheckConstraint("code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'", name="code_valid"),
        CheckConstraint("length(btrim(name)) BETWEEN 1 AND 200", name="name_valid"),
        _ids("subject_ids", 20),
        CheckConstraint(
            "cardinality(editor_staff_profile_ids) >= 1 AND m29_ids_valid(editor_staff_profile_ids, 20)",
            name="editor_staff_profile_ids_valid",
        ),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
    )
    institution_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    code: Mapped[str] = mapped_column(String(32))
    name: Mapped[str] = mapped_column(String(200))
    subject_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    editor_staff_profile_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=sa_text("now()"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=sa_text("now()"))


class QuestionItem(OnlineTestRow, Base):
    __tablename__ = "question_items"
    __table_args__ = (
        _fk("bank_id", "question_banks"),
        _fk("created_by_profile_id", "role_profiles"),
        UniqueConstraint("id", "tenant_id", name="uq_question_items_ref_tenant"),
        CheckConstraint(
            "kind IN ('single_choice', 'multiple_choice', 'true_false', 'short_text', 'numeric', 'essay', 'order')",
            name="kind_valid",
        ),
        CheckConstraint("length(btrim(stem)) BETWEEN 1 AND 10000", name="stem_valid"),
        CheckConstraint("length(btrim(language)) BETWEEN 2 AND 35", name="language_valid"),
        CheckConstraint(
            "jsonb_typeof(options) = 'array' AND ("
            "(kind IN ('single_choice', 'multiple_choice', 'order') AND jsonb_array_length(options) BETWEEN 2 AND 10) "
            "OR (kind = 'true_false' AND jsonb_array_length(options) = 2) "
            "OR (kind IN ('short_text', 'numeric', 'essay') AND jsonb_array_length(options) = 0))",
            name="options_valid",
        ),
        CheckConstraint(
            "(kind IN ('single_choice', 'true_false') AND "
            "jsonb_array_length(jsonb_path_query_array(options, '$[*] ? (@.correct == true)')) = 1) "
            "OR (kind = 'multiple_choice' AND "
            "jsonb_array_length(jsonb_path_query_array(options, '$[*] ? (@.correct == true)')) BETWEEN 1 AND 10) "
            "OR (kind IN ('order', 'short_text', 'numeric', 'essay') AND "
            "NOT (options @> '[{\"correct\": true}]'::jsonb))",
            name="options_correct_valid",
        ),
        CheckConstraint(
            "jsonb_typeof(accepted_answers) = 'array' AND ("
            "(kind = 'short_text' AND jsonb_array_length(accepted_answers) BETWEEN 1 AND 20) "
            "OR (kind <> 'short_text' AND jsonb_array_length(accepted_answers) = 0))",
            name="accepted_answers_valid",
        ),
        CheckConstraint("(kind = 'numeric') = (numeric_answer IS NOT NULL)", name="numeric_kind_valid"),
        CheckConstraint(
            "numeric_answer IS NULL OR (jsonb_typeof(numeric_answer) = 'object' AND "
            "jsonb_typeof(numeric_answer->'value') = 'number' AND "
            "jsonb_typeof(numeric_answer->'tolerance') = 'number' AND "
            "(numeric_answer->>'tolerance')::numeric >= 0)",
            name="numeric_answer_valid",
        ),
        CheckConstraint(
            "max_points BETWEEN 0.5 AND 100 AND max_points * 2 = trunc(max_points * 2)", name="max_points_valid"
        ),
        CheckConstraint(
            "negative_points BETWEEN 0 AND 100 AND negative_points <= max_points", name="negative_points_valid"
        ),
        CheckConstraint("negative_points = 0 OR kind NOT IN ('essay', 'order')", name="negative_points_kind_valid"),
        CheckConstraint("difficulty IS NULL OR difficulty IN ('easy', 'medium', 'hard')", name="difficulty_valid"),
        _ids("outcome_ids", 20),
        CheckConstraint(
            "qti_identifier IS NULL OR length(btrim(qti_identifier)) BETWEEN 1 AND 200", name="qti_identifier_valid"
        ),
        CheckConstraint("explanation IS NULL OR length(explanation) <= 5000", name="explanation_valid"),
        CheckConstraint("source IN ('manual', 'ai_generated')", name="source_valid"),
        CheckConstraint("status IN ('draft', 'in_review', 'approved', 'retired')", name="status_valid"),
        CheckConstraint("version >= 1", name="version_positive"),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        Index("ix_question_items_bank", "bank_id"),
    )
    bank_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(String(24))
    stem: Mapped[str] = mapped_column(Text())
    language: Mapped[str] = mapped_column(String(35))
    options: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    accepted_answers: Mapped[list[str]] = mapped_column(JSONB())
    numeric_answer: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    max_points: Mapped[Decimal] = mapped_column(Numeric(5, 1))
    negative_points: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    difficulty: Mapped[str | None] = mapped_column(String(16))
    outcome_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    qti_identifier: Mapped[str | None] = mapped_column(String(200))
    explanation: Mapped[str | None] = mapped_column(Text())
    source: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(16))
    version: Mapped[int] = mapped_column(Integer())
    created_by_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=sa_text("now()"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=sa_text("now()"))


class OnlineTest(OnlineTestRow, Base):
    __tablename__ = "online_tests"
    __table_args__ = (
        _fk("course_space_id", "course_spaces"),
        _fk("assessment_id", "assessments"),
        UniqueConstraint("id", "tenant_id", name="uq_online_tests_ref_tenant"),
        CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name="title_valid"),
        CheckConstraint("mode IN ('practice', 'graded', 'adaptive')", name="mode_valid"),
        CheckConstraint(
            "jsonb_typeof(sections) = 'array' AND jsonb_array_length(sections) BETWEEN 1 AND 20",
            name="sections_valid",
        ),
        CheckConstraint(
            "mode <> 'adaptive' OR NOT (sections @> '[{\"pool\": null}]'::jsonb)", name="adaptive_pool_valid"
        ),
        CheckConstraint("time_limit_minutes IS NULL OR time_limit_minutes BETWEEN 1 AND 600", name="time_limit_valid"),
        CheckConstraint("closes_at > opens_at", name="closes_after_opens"),
        CheckConstraint("attempts_allowed IS NULL OR attempts_allowed BETWEEN 1 AND 10", name="attempts_allowed_range"),
        CheckConstraint("attempts_allowed IS NOT NULL OR mode = 'practice'", name="attempts_allowed_mode"),
        CheckConstraint("show_results IN ('immediately', 'after_close', 'manual')", name="show_results_valid"),
        CheckConstraint("pass_mark_bps IS NULL OR pass_mark_bps BETWEEN 1 AND 10000", name="pass_mark_valid"),
        CheckConstraint("NOT proctored OR mode <> 'practice'", name="proctored_mode"),
        CheckConstraint("status IN ('draft', 'scheduled', 'open', 'closed', 'archived')", name="status_valid"),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        Index("ix_online_tests_space", "course_space_id"),
    )
    course_space_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    assessment_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    title: Mapped[str] = mapped_column(String(200))
    mode: Mapped[str] = mapped_column(String(16))
    sections: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    time_limit_minutes: Mapped[int | None] = mapped_column(Integer())
    opens_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    closes_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempts_allowed: Mapped[int | None] = mapped_column(Integer())
    shuffle_options: Mapped[bool] = mapped_column(Boolean())
    show_results: Mapped[str] = mapped_column(String(16))
    pass_mark_bps: Mapped[int | None] = mapped_column(Integer())
    proctored: Mapped[bool] = mapped_column(Boolean())
    status: Mapped[str] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=sa_text("now()"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=sa_text("now()"))


class TestAttempt(OnlineTestRow, Base):
    __tablename__ = "test_attempts"
    __table_args__ = (
        _fk("test_id", "online_tests"),
        _fk("learner_id", "learners"),
        UniqueConstraint("id", "tenant_id", name="uq_test_attempts_ref_tenant"),
        UniqueConstraint("test_id", "learner_id", "attempt_number", name="uq_test_attempts_number"),
        UniqueConstraint("test_id", "learner_id", "client_id", name="uq_test_attempts_learner_client"),
        CheckConstraint("attempt_number >= 1", name="attempt_number_positive"),
        CheckConstraint(
            "status IN ('in_progress', 'submitted', 'auto_submitted', 'marked', 'released')", name="status_valid"
        ),
        CheckConstraint("(status = 'in_progress') = (submitted_at IS NULL)", name="submitted_at_status_valid"),
        CheckConstraint("submitted_at IS NULL OR submitted_at >= started_at", name="submitted_at_order_valid"),
        CheckConstraint(
            "(status <> 'in_progress' OR score_points IS NULL) AND "
            "(status NOT IN ('marked', 'released') OR score_points IS NOT NULL)",
            name="score_status_valid",
        ),
        CheckConstraint("max_points >= 0.5 AND max_points * 2 = trunc(max_points * 2)", name="max_points_valid"),
        CheckConstraint(
            "score_points IS NULL OR (score_points >= -max_points AND score_points <= max_points)", name="score_range"
        ),
        CheckConstraint(f"client_id ~ '{UUID_REGEX}'", name="client_id_valid"),
        CheckConstraint(
            "(delivery IS NULL) = (deadline_at IS NULL) AND (status <> 'in_progress' OR delivery IS NOT NULL) AND "
            "(delivery IS NULL OR jsonb_typeof(delivery) = 'array') AND "
            "(deadline_at IS NULL OR deadline_at > started_at)",
            name="delivery_valid",
        ),
        CheckConstraint(
            "delivery IS NULL OR NOT jsonb_path_exists(delivery, '$.** ? (exists(@.correct) || "
            "exists(@.acceptedAnswers) || exists(@.numericAnswer) || exists(@.explanation))')",
            name="delivery_no_key",
        ),
        Index("ix_test_attempts_test", "test_id"),
        Index("ix_test_attempts_learner", "learner_id"),
    )
    test_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    attempt_number: Mapped[int] = mapped_column(Integer())
    status: Mapped[str] = mapped_column(String(16))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    score_points: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    max_points: Mapped[Decimal] = mapped_column(Numeric(9, 1))
    client_id: Mapped[str] = mapped_column(String(36))
    device_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    # Server-only (D99): the learner-safe sections as delivered, and when answers stop being accepted.
    delivery: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONB(none_as_null=True))
    deadline_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class TestResponse(OnlineTestRow, Base):
    __tablename__ = "test_responses"
    __table_args__ = (
        _fk("attempt_id", "test_attempts"),
        _fk("item_id", "question_items"),
        _fk("marked_by_staff_profile_id", "role_profiles"),
        UniqueConstraint("attempt_id", "item_id", name="uq_test_responses_attempt_item"),
        _ids("selected_option_ids", 10),
        CheckConstraint(
            "text_answer IS NULL OR text_answer ~ '^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'",
            name="text_answer_encrypted",
        ),
        CheckConstraint(
            "numeric_answer IS NULL OR (numeric_answer <> 'NaN'::double precision AND "
            "numeric_answer <> 'Infinity'::double precision AND numeric_answer <> '-Infinity'::double precision)",
            name="numeric_answer_finite",
        ),
        CheckConstraint(
            "(manual_score IS NOT NULL) = (marked_by_staff_profile_id IS NOT NULL)", name="manual_marker_valid"
        ),
        CheckConstraint("request_key IS NULL OR length(request_key) BETWEEN 1 AND 255", name="request_key_valid"),
        Index("ix_test_responses_attempt", "attempt_id"),
    )
    attempt_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    item_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    selected_option_ids: Mapped[list[str]] = mapped_column(ARRAY(String(32)))
    text_answer: Mapped[str | None] = mapped_column(Text())
    numeric_answer: Mapped[float | None] = mapped_column(DOUBLE_PRECISION())
    flagged: Mapped[bool] = mapped_column(Boolean())
    auto_score: Mapped[Decimal | None] = mapped_column(Numeric(7, 2))
    manual_score: Mapped[Decimal | None] = mapped_column(Numeric(7, 2))
    marked_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    answered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Server-only (D99): the `Idempotency-Key` of the latest save, for outbox replays after the 24 h key window.
    request_key: Mapped[str | None] = mapped_column(String(255))


class ItemStatistic(OnlineTestRow, Base):
    __tablename__ = "item_statistics"
    __table_args__ = (
        _fk("item_id", "question_items"),
        _fk("test_id", "online_tests"),
        UniqueConstraint("item_id", "test_id", name="uq_item_statistics_item_test", postgresql_nulls_not_distinct=True),
        CheckConstraint("responses >= 0", name="responses_non_negative"),
        CheckConstraint("facility_bps BETWEEN 0 AND 10000", name="facility_bps_range"),
        CheckConstraint(
            "discrimination IS NULL OR (discrimination <> 'NaN'::double precision AND discrimination BETWEEN -1 AND 1)",
            name="discrimination_range",
        ),
        CheckConstraint("jsonb_typeof(option_counts) = 'object'", name="option_counts_valid"),
        Index("ix_item_statistics_item", "item_id"),
        Index("ix_item_statistics_test", "test_id"),
    )
    item_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    test_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    responses: Mapped[int] = mapped_column(Integer())
    facility_bps: Mapped[int] = mapped_column(Integer())
    discrimination: Mapped[float | None] = mapped_column(DOUBLE_PRECISION())
    option_counts: Mapped[dict[str, int]] = mapped_column(JSONB())
    computed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
