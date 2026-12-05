"""M40 tenant records. Replay metadata is server-only."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from nexus.core.models import ID_LENGTH, Base, id_column


def _fk(column: str, target: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def _ref(table: str) -> UniqueConstraint:
    return UniqueConstraint("id", "tenant_id", name=f"uq_{table}_ref_tenant")


def _text(column: str, low: int, high: int) -> str:
    return f"{column} = btrim({column}) AND length({column}) BETWEEN {low} AND {high}"


def _encrypted(column: str) -> CheckConstraint:
    return CheckConstraint(
        f"{column} IS NULL OR {column} ~ '^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'",
        name=f"{column}_encrypted",
    )


TIER_VALID = "tier IN ('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')"
ACADEMIC_CODE = r"^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$"


class TestPrepRow:
    id: Mapped[str] = id_column(primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)


class TestSeries(TestPrepRow, Base):
    __tablename__ = "test_series"
    __table_args__ = (
        _fk("institution_id", "institutions"),
        _ref("test_series"),
        CheckConstraint(f"code ~ '{ACADEMIC_CODE}'", name="code_valid"),
        CheckConstraint(_text("name", 1, 200), name="name_valid"),
        CheckConstraint(_text("target_exam", 1, 100), name="exam_valid"),
        CheckConstraint("status IN ('draft', 'active', 'completed')", name="status_valid"),
        CheckConstraint("updated_at >= created_at", name="updated_valid"),
    )
    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    code: Mapped[str] = mapped_column(String(32))
    name: Mapped[str] = mapped_column(String(200))
    target_exam: Mapped[str] = mapped_column(String(100))
    status: Mapped[str] = mapped_column(String(12))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    class_groups: Mapped[list[TestSeriesClassGroup]] = relationship(
        lazy="selectin", order_by="TestSeriesClassGroup.position"
    )
    tests: Mapped[list[TestSeriesTest]] = relationship(lazy="selectin", order_by="TestSeriesTest.position")

    @property
    def class_group_ids(self) -> list[str]:
        return [row.class_group_id for row in self.class_groups]

    @property
    def test_ids(self) -> list[str]:
        return [row.test_id for row in self.tests]


class TestSeriesClassGroup(Base):
    __tablename__ = "test_series_class_groups"
    __table_args__ = (
        _fk("series_id", "test_series"),
        _fk("class_group_id", "class_groups"),
        UniqueConstraint("series_id", "class_group_id", name="uq_test_series_class_groups_member"),
        CheckConstraint("position BETWEEN 1 AND 50", name="position_valid"),
    )
    series_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    position: Mapped[int] = mapped_column(Integer(), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)
    class_group_id: Mapped[str] = mapped_column(String(ID_LENGTH))


class TestSeriesTest(Base):
    __tablename__ = "test_series_tests"
    __table_args__ = (
        _fk("series_id", "test_series"),
        _fk("test_id", "online_tests"),
        UniqueConstraint("series_id", "test_id", name="uq_test_series_tests_member"),
        CheckConstraint("position BETWEEN 1 AND 100", name="position_valid"),
    )
    series_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    position: Mapped[int] = mapped_column(Integer(), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)
    test_id: Mapped[str] = mapped_column(String(ID_LENGTH))


class TestRank(TestPrepRow, Base):
    """Its server-only ID orders the results."""

    __tablename__ = "test_ranks"
    __table_args__ = (
        _fk("series_id", "test_series"),
        _fk("test_id", "online_tests"),
        _fk("learner_id", "learners"),
        CheckConstraint("m40_score_valid(score_points, max_points)", name="points_valid"),
        CheckConstraint("rank BETWEEN 1 AND participants", name="rank_valid"),
        CheckConstraint("percentile_bps BETWEEN 0 AND 10000", name="percentile_valid"),
        CheckConstraint("m40_sections_valid(section_scores)", name="sections_valid"),
        Index("ix_test_ranks_series", "series_id"),
    )
    series_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    test_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    score_points: Mapped[Decimal] = mapped_column(Numeric())
    max_points: Mapped[Decimal] = mapped_column(Numeric())
    participants: Mapped[int] = mapped_column(Integer())
    rank: Mapped[int] = mapped_column(Integer())
    percentile_bps: Mapped[int] = mapped_column(Integer())
    section_scores: Mapped[list[dict[str, str | int | float]]] = mapped_column(JSONB())
    published_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Doubt(TestPrepRow, Base):
    __tablename__ = "doubts"
    __table_args__ = (
        _fk("learner_id", "learners"),
        _fk("course_space_id", "course_spaces"),
        _fk("question_item_id", "question_items"),
        _fk("subject_id", "subjects"),
        _ref("doubts"),
        _encrypted("text"),
        CheckConstraint("attachment_count BETWEEN 0 AND 5", name="attachments_valid"),
        CheckConstraint("status IN ('open', 'ai_answered', 'answered', 'closed')", name="status_valid"),
        Index("ix_doubts_learner", "learner_id"),
    )
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    course_space_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    question_item_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    subject_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    text: Mapped[str] = mapped_column(Text())
    attachment_count: Mapped[int] = mapped_column(Integer())
    status: Mapped[str] = mapped_column(String(12))
    client_id: Mapped[str] = mapped_column(Uuid(as_uuid=False))
    device_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    close_key: Mapped[str | None] = mapped_column(String(64))


class DoubtAnswer(TestPrepRow, Base):
    __tablename__ = "doubt_answers"
    __table_args__ = (
        _fk("doubt_id", "doubts"),
        _fk("answered_by_staff_profile_id", "role_profiles"),
        _fk("verified_by_staff_profile_id", "role_profiles"),
        UniqueConstraint("tenant_id", "request_user_id", "request_key", name="uq_doubt_answers_request"),
        CheckConstraint("kind IN ('ai', 'staff')", name="kind_valid"),
        _encrypted("text"),
        CheckConstraint(TIER_VALID, name="tier_valid"),
        CheckConstraint("m40_sources_valid(sources)", name="sources_valid"),
        CheckConstraint(
            "(kind = 'ai') = ai_generated AND (kind = 'ai') = (tier IS NOT NULL) "
            "AND (kind = 'ai') = (jsonb_array_length(sources) > 0) "
            "AND (kind = 'staff') = (answered_by_staff_profile_id IS NOT NULL) "
            "AND (kind = 'ai' OR verified_by_staff_profile_id IS NULL)",
            name="authorship_valid",
        ),
        CheckConstraint(
            "(request_key IS NULL) = (request_user_id IS NULL) AND length(request_key) BETWEEN 1 AND 255",
            name="request_valid",
        ),
        Index("ix_doubt_answers_doubt", "doubt_id"),
    )
    doubt_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(String(5))
    text: Mapped[str] = mapped_column(Text())
    ai_generated: Mapped[bool] = mapped_column(Boolean())
    tier: Mapped[str | None] = mapped_column(String(16))
    sources: Mapped[list[dict[str, object]]] = mapped_column(JSONB())
    answered_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    verified_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    request_user_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    request_key: Mapped[str | None] = mapped_column(String(255))
    verify_key: Mapped[str | None] = mapped_column(String(64))


class WeakTopicPlan(TestPrepRow, Base):
    __tablename__ = "weak_topic_plans"
    __table_args__ = (
        _fk("learner_id", "learners"),
        _fk("series_id", "test_series"),
        _fk("shared_by_staff_profile_id", "role_profiles"),
        _ref("weak_topic_plans"),
        CheckConstraint("ai_generated", name="ai_valid"),
        CheckConstraint(TIER_VALID, name="tier_valid"),
        CheckConstraint("status IN ('draft', 'shared')", name="status_valid"),
        CheckConstraint(
            "(status = 'shared') = (shared_by_staff_profile_id IS NOT NULL) "
            "AND (status = 'shared') = (shared_at IS NOT NULL)",
            name="shared_valid",
        ),
        Index("ix_weak_topic_plans_learner", "learner_id"),
    )
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    series_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    ai_generated: Mapped[bool] = mapped_column(Boolean())
    tier: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(6))
    shared_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    shared_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    share_key: Mapped[str | None] = mapped_column(String(64))
    topics: Mapped[list[WeakTopic]] = relationship(lazy="selectin", order_by="WeakTopic.position")


class WeakTopic(Base):
    __tablename__ = "weak_topic_plan_topics"
    __table_args__ = (
        _fk("plan_id", "weak_topic_plans"),
        _fk("outcome_id", "outcomes"),
        UniqueConstraint("plan_id", "outcome_id", name="uq_weak_topic_plan_topics_outcome"),
        CheckConstraint("position BETWEEN 1 AND 10", name="position_valid"),
        CheckConstraint(_text("reason", 1, 300), name="reason_valid"),
        CheckConstraint("suggested_item_count BETWEEN 1 AND 50", name="item_count_valid"),
    )
    plan_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    position: Mapped[int] = mapped_column(Integer(), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)
    outcome_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    reason: Mapped[str] = mapped_column(String(300))
    suggested_item_count: Mapped[int] = mapped_column(Integer())


class ParentReport(TestPrepRow, Base):
    __tablename__ = "parent_reports"
    __table_args__ = (
        _fk("learner_id", "learners"),
        _fk("series_id", "test_series"),
        _fk("sent_by_staff_profile_id", "role_profiles"),
        CheckConstraint("period_end >= period_start", name="period_valid"),
        CheckConstraint("tests_taken >= 0", name="tests_valid"),
        CheckConstraint("average_percentile_bps BETWEEN 0 AND 10000", name="percentile_valid"),
        CheckConstraint("attendance_bps BETWEEN 0 AND 10000", name="attendance_valid"),
        _encrypted("teacher_comment"),
        CheckConstraint("status IN ('draft', 'sent')", name="status_valid"),
        CheckConstraint(
            "(status = 'sent') = (sent_by_staff_profile_id IS NOT NULL) AND (status = 'sent') = (sent_at IS NOT NULL)",
            name="sent_valid",
        ),
        Index("ix_parent_reports_learner", "learner_id"),
    )
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    series_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    period_start: Mapped[date] = mapped_column(Date())
    period_end: Mapped[date] = mapped_column(Date())
    tests_taken: Mapped[int] = mapped_column(Integer())
    average_percentile_bps: Mapped[int | None] = mapped_column(Integer())
    attendance_bps: Mapped[int | None] = mapped_column(Integer())
    teacher_comment: Mapped[str | None] = mapped_column(Text())
    status: Mapped[str] = mapped_column(String(5))
    sent_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
