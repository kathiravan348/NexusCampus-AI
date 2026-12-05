"""Tenant-owned surveys, responses, and read-only AI themes."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column, relationship

from nexus.core.models import ID_LENGTH, Base, id_column


def _fk(column: str, target: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def _survey_fk(column: str, target: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint(
        [column, "survey_id", "tenant_id"], [f"{target}.id", f"{target}.survey_id", f"{target}.tenant_id"]
    )


def _text(column: str, low: int, high: int) -> str:
    return f"{column} = btrim({column}) AND length({column}) BETWEEN {low} AND {high}"


def _enum(column: str, values: str) -> CheckConstraint:
    return CheckConstraint(f"{column} IN ({', '.join(map(repr, values.split()))})", name=f"{column}_valid")


def _sealed(column: str) -> CheckConstraint:
    return CheckConstraint(
        f"{column} IS NULL OR {column} ~ '^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'",
        name=f"{column}_encrypted",
    )


class TenantRow:
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)


class SurveyRow(TenantRow):
    id: Mapped[str] = id_column(primary_key=True)


class Survey(SurveyRow, Base):
    __tablename__ = "surveys"
    __table_args__ = (
        _fk("institution_id", "institutions"),
        _fk("subject_staff_profile_id", "role_profiles"),
        _fk("created_by_staff_profile_id", "role_profiles"),
        UniqueConstraint("id", "tenant_id", name="uq_surveys_ref_tenant"),
        CheckConstraint(_text("title", 1, 200), name="title_valid"),
        _enum("kind", "course_feedback faculty_feedback parent staff general"),
        _enum("audience", "learners guardians staff"),
        _enum("anonymity", "anonymous confidential named"),
        _enum("status", "draft open closed archived"),
        CheckConstraint("(kind = 'faculty_feedback') = (subject_staff_profile_id IS NOT NULL)", name="subject_valid"),
        CheckConstraint(
            "min_responses_to_show BETWEEN 3 AND 50 AND (anonymity = 'named' OR min_responses_to_show >= 5)",
            name="minimum_valid",
        ),
        CheckConstraint("closes_at > opens_at", name="window_valid"),
        CheckConstraint("updated_at >= created_at", name="updated_valid"),
    )

    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    title: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(16))
    audience: Mapped[str] = mapped_column(String(9))
    subject_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    anonymity: Mapped[str] = mapped_column(String(12))
    min_responses_to_show: Mapped[int] = mapped_column(Integer)
    opens_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    closes_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(8))
    created_by_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    questions: Mapped[list[SurveyQuestion]] = relationship(lazy="selectin", order_by="SurveyQuestion.position")
    class_targets: Mapped[list[SurveyClassGroup]] = relationship(lazy="selectin", order_by="SurveyClassGroup.position")
    course_targets: Mapped[list[SurveyCourseSpace]] = relationship(
        lazy="selectin", order_by="SurveyCourseSpace.position"
    )

    @property
    def target_class_group_ids(self) -> list[str]:
        return [row.class_group_id for row in self.class_targets]

    @property
    def target_course_space_ids(self) -> list[str]:
        return [row.course_space_id for row in self.course_targets]


class SurveyQuestion(SurveyRow, Base):
    __tablename__ = "survey_questions"
    __table_args__ = (
        _fk("survey_id", "surveys"),
        UniqueConstraint("id", "survey_id", "tenant_id", name="uq_survey_questions_ref_survey"),
        UniqueConstraint("survey_id", "position", name="uq_survey_questions_position"),
        CheckConstraint("position BETWEEN 1 AND 50", name="position_valid"),
        CheckConstraint(_text("prompt", 1, 500), name="prompt_valid"),
        CheckConstraint(
            "(type = 'rating' AND scale_max IS NOT NULL AND scale_max IN (3, 5, 7, 10) "
            "AND options IS NULL AND max_length IS NULL) OR "
            "(type IN ('single_choice', 'multiple_choice') AND scale_max IS NULL "
            "AND options IS NOT NULL AND m44_options_valid(options) AND max_length IS NULL) OR "
            "(type = 'text' AND scale_max IS NULL AND options IS NULL AND max_length IS NOT NULL "
            "AND max_length BETWEEN 1 AND 2000)",
            name="shape_valid",
        ),
    )

    survey_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    position: Mapped[int] = mapped_column(Integer)
    type: Mapped[str] = mapped_column(String(15))
    prompt: Mapped[str] = mapped_column(String(500))
    required: Mapped[bool] = mapped_column(Boolean)
    scale_max: Mapped[int | None] = mapped_column(Integer)
    options: Mapped[list[str] | None] = mapped_column(ARRAY(String(200)))
    max_length: Mapped[int | None] = mapped_column(Integer)


class SurveyTarget(TenantRow):
    survey_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    position: Mapped[int] = mapped_column(Integer, primary_key=True)


class SurveyClassGroup(SurveyTarget, Base):
    __tablename__ = "survey_class_groups"
    __table_args__ = (
        _fk("survey_id", "surveys"),
        _fk("class_group_id", "class_groups"),
        UniqueConstraint("survey_id", "class_group_id", name="uq_survey_class_groups_member"),
        CheckConstraint("position BETWEEN 1 AND 50", name="position_valid"),
    )
    class_group_id: Mapped[str] = mapped_column(String(ID_LENGTH))


class SurveyCourseSpace(SurveyTarget, Base):
    __tablename__ = "survey_course_spaces"
    __table_args__ = (
        _fk("survey_id", "surveys"),
        _fk("course_space_id", "course_spaces"),
        UniqueConstraint("survey_id", "course_space_id", name="uq_survey_course_spaces_member"),
        CheckConstraint("position BETWEEN 1 AND 50", name="position_valid"),
    )
    course_space_id: Mapped[str] = mapped_column(String(ID_LENGTH))


class SurveyResultViewer(TenantRow, Base):
    __tablename__ = "survey_result_viewers"
    __table_args__ = (_fk("survey_id", "surveys"), _fk("staff_profile_id", "role_profiles"))
    survey_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)


class SurveyResponse(SurveyRow, Base):
    __tablename__ = "survey_responses"
    __table_args__ = (
        _fk("survey_id", "surveys"),
        _fk("respondent_profile_id", "role_profiles"),
        _fk("request_user_id", "users"),
        UniqueConstraint("id", "survey_id", "tenant_id", name="uq_survey_responses_ref_survey"),
        UniqueConstraint("survey_id", "client_id", name="uq_survey_responses_client"),
        UniqueConstraint("survey_id", "request_key", name="uq_survey_responses_key"),
        CheckConstraint("anonymous = (respondent_profile_id IS NULL)", name="respondent_valid"),
        CheckConstraint(
            "NOT anonymous OR (device_id IS NULL AND request_user_id IS NULL AND m44_day_id_valid(id, submitted_at))",
            name="anonymous_valid",
        ),
    )

    survey_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    respondent_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    anonymous: Mapped[bool] = mapped_column(Boolean)
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    client_id: Mapped[UUID] = mapped_column(Uuid)
    device_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    request_key: Mapped[str | None] = mapped_column(String(64))
    request_user_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    answers: Mapped[list[SurveyAnswer]] = relationship(
        lazy="selectin",
        order_by="SurveyAnswer.position",
        foreign_keys="[SurveyAnswer.response_id, SurveyAnswer.survey_id, SurveyAnswer.tenant_id]",
    )


class SurveyAnswer(TenantRow, Base):
    __tablename__ = "survey_answers"
    __table_args__ = (
        _survey_fk("response_id", "survey_responses"),
        _survey_fk("question_id", "survey_questions"),
        UniqueConstraint("response_id", "position", name="uq_survey_answers_position"),
        CheckConstraint("position BETWEEN 1 AND 50", name="position_valid"),
        CheckConstraint("rating >= 1", name="rating_valid"),
        _sealed("text"),
        CheckConstraint("m44_indexes_valid(option_indexes)", name="indexes_valid"),
        CheckConstraint(
            "(rating IS NOT NULL)::int + (cardinality(option_indexes) > 0)::int + (text IS NOT NULL)::int = 1",
            name="value_valid",
        ),
    )

    response_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    question_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    survey_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    position: Mapped[int] = mapped_column(Integer)
    rating: Mapped[int | None] = mapped_column(Integer)
    option_indexes: Mapped[list[int]] = mapped_column(ARRAY(Integer))
    text: Mapped[str | None] = mapped_column(Text())


class SurveyAnsweredMarker(TenantRow, Base):
    __tablename__ = "survey_answered_markers"
    __table_args__ = (_fk("survey_id", "surveys"), _fk("person_id", "people"))
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), primary_key=True)
    survey_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    person_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)


class ThemeSummary(SurveyRow, Base):
    __tablename__ = "theme_summaries"
    __table_args__ = (
        _fk("survey_id", "surveys"),
        _survey_fk("question_id", "survey_questions"),
        _fk("published_by_staff_profile_id", "role_profiles"),
        UniqueConstraint("id", "tenant_id", name="uq_theme_summaries_ref_tenant"),
        CheckConstraint("ai_generated", name="ai_valid"),
        _enum("tier", "fast balanced reasoning embedding multimodal"),
        CheckConstraint(_text("summary", 1, 3000), name="summary_valid"),
        CheckConstraint("based_on_responses >= 1", name="based_on_valid"),
        _enum("status", "draft published"),
        CheckConstraint(
            "(status = 'published') = (published_by_staff_profile_id IS NOT NULL) AND "
            "(status = 'published') = (published_at IS NOT NULL)",
            name="published_valid",
        ),
    )

    survey_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    question_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    ai_generated: Mapped[bool] = mapped_column(Boolean)
    tier: Mapped[str] = mapped_column(String(10))
    summary: Mapped[str] = mapped_column(String(3000))
    based_on_responses: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(9))
    published_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    themes: Mapped[list[SurveyTheme]] = relationship(lazy="selectin", order_by="SurveyTheme.position")


class SurveyTheme(TenantRow, Base):
    __tablename__ = "survey_themes"
    __table_args__ = (
        _fk("summary_id", "theme_summaries"),
        CheckConstraint("position BETWEEN 1 AND 20", name="position_valid"),
        CheckConstraint(_text("label", 1, 100), name="label_valid"),
        CheckConstraint("mention_count >= 1", name="mentions_valid"),
        _enum("sentiment", "positive neutral negative mixed"),
    )

    summary_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    position: Mapped[int] = mapped_column(Integer, primary_key=True)
    label: Mapped[str] = mapped_column(String(100))
    mention_count: Mapped[int] = mapped_column(Integer)
    sentiment: Mapped[str] = mapped_column(String(8))
