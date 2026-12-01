"""SQLAlchemy mappings for migration 0041_curriculum (M29, NEX-280)."""

from datetime import date, datetime
from decimal import Decimal
from typing import Any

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
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base, id_column


def _updated() -> CheckConstraint:
    return CheckConstraint("updated_at >= created_at", name="updated_at_valid")


_CODE = "code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'"


def _ids(column: str, limit: int) -> CheckConstraint:
    return CheckConstraint(f"m29_ids_valid({column}, {limit})", name=f"{column}_valid")


class CurriculumRow:
    id: Mapped[str] = id_column(primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)


class Stamped:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class OutcomeFramework(CurriculumRow, Stamped, Base):
    __tablename__ = "outcome_frameworks"
    __table_args__ = (
        ForeignKeyConstraint(["institution_id", "tenant_id"], ["institutions.id", "institutions.tenant_id"]),
        UniqueConstraint("id", "tenant_id", name="uq_outcome_frameworks_ref_tenant"),
        CheckConstraint(
            "kind IN ('standards', 'course_outcomes', 'program_outcomes', 'milestones', 'skills')", name="kind_valid"
        ),
        CheckConstraint("source IN ('local', 'case_import')", name="source_valid"),
        CheckConstraint("(source = 'case_import') = (case_document_uri IS NOT NULL)", name="case_uri_valid"),
        CheckConstraint(_CODE, name="code_valid"),
        CheckConstraint("length(btrim(name)) > 0", name="name_present"),
        _updated(),
    )
    institution_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    code: Mapped[str] = mapped_column(String(32))
    name: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(24))
    source: Mapped[str] = mapped_column(String(16))
    case_document_uri: Mapped[str | None] = mapped_column(Text())
    version: Mapped[str] = mapped_column(String(32))
    active: Mapped[bool] = mapped_column(Boolean())


class Outcome(CurriculumRow, Stamped, Base):
    __tablename__ = "outcomes"
    __table_args__ = (
        ForeignKeyConstraint(["framework_id", "tenant_id"], ["outcome_frameworks.id", "outcome_frameworks.tenant_id"]),
        ForeignKeyConstraint(["parent_id", "tenant_id"], ["outcomes.id", "outcomes.tenant_id"]),
        UniqueConstraint("id", "tenant_id", name="uq_outcomes_ref_tenant"),
        UniqueConstraint("framework_id", "code", name="uq_outcomes_framework_code"),
        CheckConstraint("parent_id IS NULL OR parent_id <> id", name="parent_not_self"),
        CheckConstraint("code ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$'", name="code_valid"),
        CheckConstraint("length(btrim(statement)) BETWEEN 1 AND 2000", name="statement_valid"),
        CheckConstraint('"order" >= 1', name="order_positive"),
        _ids("subject_ids", 20),
        _ids("year_level_ids", 20),
        _updated(),
    )
    framework_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    parent_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    code: Mapped[str] = mapped_column(String(64))
    statement: Mapped[str] = mapped_column(Text())
    order: Mapped[int] = mapped_column(Integer())
    case_item_id: Mapped[str | None] = mapped_column(String(36))
    subject_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    year_level_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))


class OutcomeMapping(CurriculumRow, Base):
    __tablename__ = "outcome_mappings"
    __table_args__ = (
        ForeignKeyConstraint(["from_outcome_id", "tenant_id"], ["outcomes.id", "outcomes.tenant_id"]),
        ForeignKeyConstraint(["to_outcome_id", "tenant_id"], ["outcomes.id", "outcomes.tenant_id"]),
        CheckConstraint("from_outcome_id <> to_outcome_id", name="not_self"),
        CheckConstraint("strength BETWEEN 1 AND 3", name="strength_valid"),
    )
    from_outcome_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    to_outcome_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    strength: Mapped[int] = mapped_column(Integer())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class SyllabusUnit(CurriculumRow, Stamped, Base):
    __tablename__ = "syllabus_units"
    __table_args__ = (
        ForeignKeyConstraint(["subject_id", "tenant_id"], ["subjects.id", "subjects.tenant_id"]),
        CheckConstraint(_CODE, name="code_valid"),
        CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name="title_valid"),
        CheckConstraint('"order" >= 1', name="order_positive"),
        CheckConstraint("planned_hours IS NULL OR planned_hours BETWEEN 0 AND 500", name="planned_hours_valid"),
        CheckConstraint("jsonb_typeof(topics) = 'array'", name="topics_array"),
        _ids("outcome_ids", 50),
        _updated(),
    )
    subject_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    year_level_id: Mapped[str | None] = mapped_column(String(ID_LENGTH), ForeignKey("year_levels.id"))
    code: Mapped[str] = mapped_column(String(32))
    title: Mapped[str] = mapped_column(String(200))
    order: Mapped[int] = mapped_column(Integer())
    planned_hours: Mapped[Decimal | None] = mapped_column(Numeric())
    outcome_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    topics: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())


class LessonPlan(CurriculumRow, Stamped, Base):
    __tablename__ = "lesson_plans"
    __table_args__ = (
        ForeignKeyConstraint(
            ["subject_offering_id", "tenant_id"], ["subject_offerings.id", "subject_offerings.tenant_id"]
        ),
        ForeignKeyConstraint(["staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        ForeignKeyConstraint(
            ["reviewed_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        ForeignKeyConstraint(["timetable_slot_id", "tenant_id"], ["timetable_slots.id", "timetable_slots.tenant_id"]),
        UniqueConstraint("id", "tenant_id", name="uq_lesson_plans_ref_tenant"),
        CheckConstraint("status IN ('draft', 'submitted', 'approved', 'returned', 'delivered')", name="status_valid"),
        CheckConstraint("source IN ('manual', 'ai_draft')", name="source_valid"),
        CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name="title_valid"),
        CheckConstraint("length(objectives) <= 2000 AND length(resources) <= 2000", name="text_valid"),
        CheckConstraint("jsonb_typeof(activities) = 'array'", name="activities_array"),
        CheckConstraint("cardinality(topic_ids) >= 1", name="topic_ids_present"),
        CheckConstraint("(reviewed_by_staff_profile_id IS NULL) = (reviewed_at IS NULL)", name="review_pair_valid"),
        CheckConstraint("status <> 'returned' OR review_note IS NOT NULL", name="return_note_valid"),
        _ids("topic_ids", 20),
        _ids("outcome_ids", 20),
        _updated(),
        Index("ix_lesson_plans_offering", "subject_offering_id"),
    )
    subject_offering_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    lesson_date: Mapped[date | None] = mapped_column("date", Date())
    timetable_slot_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    title: Mapped[str] = mapped_column(String(200))
    topic_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    outcome_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    objectives: Mapped[str] = mapped_column(Text())
    activities: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    resources: Mapped[str] = mapped_column(Text())
    source: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(16))
    reviewed_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    review_note: Mapped[str | None] = mapped_column(String(1000))


class CoverageEntry(CurriculumRow, Base):
    __tablename__ = "coverage_entries"
    __table_args__ = (
        ForeignKeyConstraint(
            ["subject_offering_id", "tenant_id"], ["subject_offerings.id", "subject_offerings.tenant_id"]
        ),
        ForeignKeyConstraint(["lesson_plan_id", "tenant_id"], ["lesson_plans.id", "lesson_plans.tenant_id"]),
        UniqueConstraint("subject_offering_id", "topic_id", name="uq_coverage_entries_offering_topic"),
        CheckConstraint("status IN ('not_started', 'in_progress', 'covered')", name="status_valid"),
        CheckConstraint("(status = 'covered') = (covered_on IS NOT NULL)", name="covered_on_valid"),
    )
    subject_offering_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    topic_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    status: Mapped[str] = mapped_column(String(16))
    covered_on: Mapped[date | None] = mapped_column(Date())
    lesson_plan_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
