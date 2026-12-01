"""Frozen M29 wire shapes from contracts/src/curriculum.ts (D96)."""

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, field_validator, model_validator

from nexus.core.schemas import Contract

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Code = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$")]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
LongText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
PlanStatus = Literal["draft", "submitted", "approved", "returned", "delivered"]


def unique_ids(values: list[str], limit: int) -> list[str]:
    if len(values) > limit or len(set(values)) != len(values):
        raise ValueError("ids must be unique")
    return values


class Record(Contract):
    id: Id
    tenant_id: Id


class Stamped(Contract):
    created_at: datetime
    updated_at: datetime


class OutcomeFrameworkOut(Record, Stamped):
    institution_id: Id | None
    code: Code
    name: Name
    kind: Literal["standards", "course_outcomes", "program_outcomes", "milestones", "skills"]
    source: Literal["local", "case_import"]
    case_document_uri: str | None
    version: Annotated[str, StringConstraints(min_length=1, max_length=32)]
    active: bool


class OutcomeOut(Record, Stamped):
    framework_id: Id
    parent_id: Id | None
    code: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$")]
    statement: Annotated[str, StringConstraints(min_length=1, max_length=2000)]
    order: Annotated[int, Field(ge=1)]
    case_item_id: str | None
    subject_ids: list[Id]
    year_level_ids: list[Id]


class OutcomeMappingOut(Record):
    from_outcome_id: Id
    to_outcome_id: Id
    strength: Literal[1, 2, 3]
    created_at: datetime


class SyllabusTopic(Contract):
    id: Id
    title: Title
    order: Annotated[int, Field(ge=1)]
    outcome_ids: list[Id]


class SyllabusUnitOut(Record, Stamped):
    subject_id: Id
    year_level_id: Id | None
    code: Code
    title: Title
    order: Annotated[int, Field(ge=1)]
    planned_hours: float | None
    outcome_ids: list[Id]
    topics: list[SyllabusTopic]

    @field_validator("planned_hours", mode="before")
    @classmethod
    def _hours(cls, value: object) -> object:
        return float(value) if isinstance(value, Decimal) else value


class LessonActivity(Contract):
    order: Annotated[int, Field(ge=1)]
    title: Title
    minutes: Annotated[int, Field(ge=1, le=600)]
    kind: Literal["intro", "instruction", "practice", "discussion", "assessment", "other"]


class LessonPlanIn(Contract):
    subject_offering_id: Id
    staff_profile_id: Id
    date: date | None
    timetable_slot_id: Id | None
    title: Title
    topic_ids: Annotated[list[Id], Field(min_length=1)]
    outcome_ids: list[Id]
    objectives: LongText
    activities: Annotated[list[LessonActivity], Field(max_length=30)]
    resources: LongText
    source: Literal["manual", "ai_draft"]

    @field_validator("topic_ids", "outcome_ids")
    @classmethod
    def _unique(cls, value: list[str]) -> list[str]:
        return unique_ids(value, 20)

    @field_validator("activities")
    @classmethod
    def _orders(cls, value: list[LessonActivity]) -> list[LessonActivity]:
        if len({a.order for a in value}) != len(value):
            raise ValueError("activity orders must be unique")
        return value


class LessonPlanSubmitIn(Contract):
    pass


class LessonPlanReviewIn(Contract):
    decision: Literal["approve", "return"]
    note: Note | None

    @model_validator(mode="after")
    def _note(self) -> "LessonPlanReviewIn":
        if self.decision == "return" and self.note is None:
            raise ValueError("a returned plan needs a note")
        return self


class LessonPlanDeliveredIn(Contract):
    delivered_on: date


class LessonPlanOut(Record, Stamped):
    subject_offering_id: Id
    staff_profile_id: Id
    date: date | None
    timetable_slot_id: Id | None
    title: Title
    topic_ids: list[Id]
    outcome_ids: list[Id]
    objectives: str
    activities: list[LessonActivity]
    resources: str
    source: Literal["manual", "ai_draft"]
    status: PlanStatus
    reviewed_by_staff_profile_id: Id | None
    reviewed_at: datetime | None
    review_note: str | None


class CoverageEntryOut(Record):
    subject_offering_id: Id
    topic_id: Id
    status: Literal["not_started", "in_progress", "covered"]
    covered_on: date | None
    lesson_plan_id: Id | None
    updated_at: datetime


class SyllabusCoverage(Contract):
    subject_offering_id: Id
    topics_total: Annotated[int, Field(ge=0)]
    topics_covered: Annotated[int, Field(ge=0)]
    percent_bps: Annotated[int, Field(ge=0, le=10000)]


class CoverageOut(Contract):
    coverage: SyllabusCoverage
    entries: list[CoverageEntryOut]
