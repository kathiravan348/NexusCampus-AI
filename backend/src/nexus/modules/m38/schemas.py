"""Frozen M38 wire shapes from contracts/src/inclusion.ts (D96, NEX-305). The replay keys of sessions and goal progress
are server-only and never fields. Cross-field rules follow the contract's refines; input errors report paths only."""

import re
from datetime import date, datetime
from typing import Annotated, Literal, Self

from pydantic import ConfigDict, Field, StrictInt, StrictStr, StringConstraints, field_validator, model_validator

from nexus.core.schemas import Contract
from nexus.core.validation import check

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
InId = Annotated[StrictStr, StringConstraints(min_length=1, max_length=128)]
Text = Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
InNote = Annotated[StrictStr, StringConstraints(strip_whitespace=True, max_length=2000)]
Rating = Literal["not_started", "emerging", "progressing", "achieved"]
ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
STRICT_IN = ConfigDict(hide_input_in_errors=True, validate_by_alias=True, validate_by_name=False)


def _unique(values: list[str]) -> bool:
    return len(set(values)) == len(values)


def _iso_date(value: object) -> object:
    # `z.iso.date()`: `YYYY-MM-DD` text only (numbers and other shapes are rejected).
    if not isinstance(value, str) or not ISO_DATE.fullmatch(value):
        raise ValueError("Expected an ISO date")
    return value


class SupportPlanOut(Contract):
    id: Id
    tenant_id: Id
    learner_id: Id
    kind: Literal["iep", "ilp", "accommodation_plan", "other"]
    status: Literal["draft", "active", "under_review", "closed"]
    start_on: date
    review_on: date
    end_on: date | None
    coordinator_staff_profile_id: Id
    team_staff_profile_ids: Annotated[list[Id], Field(min_length=1, max_length=20)]
    guardian: Literal["invited", "agreed", "declined", "not_applicable"]
    guardian_responded_on: date | None
    strengths: Text
    needs_summary: Text
    created_at: datetime
    updated_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(self.updated_at >= self.created_at, "updatedAt is before createdAt")
        check(self.review_on >= self.start_on, "reviewOn is before startOn")
        check((self.status == "closed") == (self.end_on is not None), "endOn is set exactly when the plan is closed")
        check(self.end_on is None or self.end_on >= self.start_on, "endOn is before startOn")
        check(_unique(self.team_staff_profile_ids), "ids must be unique")
        check(self.coordinator_staff_profile_id in self.team_staff_profile_ids, "the coordinator is part of the team")
        check(
            (self.guardian in ("agreed", "declined")) == (self.guardian_responded_on is not None),
            "guardianRespondedOn is set exactly when the guardian agreed or declined",
        )
        return self


class SupportGoalOut(Contract):
    id: Id
    tenant_id: Id
    plan_id: Id
    area: Literal["communication", "literacy", "numeracy", "social_emotional", "motor", "independence", "other"]
    statement: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
    measure: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    target_date: date
    outcome_ids: Annotated[list[Id], Field(max_length=10)]
    source: Literal["manual", "ai_draft"]
    ai_draft_statement: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)] | None
    status: Literal["draft", "active", "achieved", "discontinued"]
    approved_by_staff_profile_id: Id | None
    approved_at: datetime | None

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(_unique(self.outcome_ids), "ids must be unique")
        approved = self.status != "draft"
        check(
            approved == (self.approved_by_staff_profile_id is not None) and approved == (self.approved_at is not None),
            "a goal leaves draft only with a person's approval",
        )
        check(
            (self.source == "ai_draft") == (self.ai_draft_statement is not None),
            "aiDraftStatement is kept exactly for AI drafts",
        )
        return self


class AccommodationOut(Contract):
    id: Id
    tenant_id: Id
    plan_id: Id
    category: Literal[
        "extra_time",
        "separate_room",
        "reader",
        "scribe",
        "assistive_technology",
        "rest_breaks",
        "modified_materials",
        "seating",
        "other",
    ]
    details: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
    applies_to: Literal["classroom", "tests", "exams", "all"]
    extra_time_percent: Annotated[int, Field(ge=1, le=100)] | None
    active: bool
    start_on: date
    end_on: date | None

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(
            (self.category == "extra_time") == (self.extra_time_percent is not None),
            "extraTimePercent is set exactly for extra time",
        )
        check(self.end_on is None or self.end_on >= self.start_on, "endOn is before startOn")
        return self


class SupportSessionOut(Contract):
    id: Id
    tenant_id: Id
    plan_id: Id
    goal_id: Id | None
    date: date
    minutes: Annotated[int, Field(ge=1, le=600)]
    delivered_by_staff_profile_id: Id
    note: Note | None


class GoalProgressOut(Contract):
    id: Id
    tenant_id: Id
    goal_id: Id
    recorded_on: date
    rating: Rating
    note: Note | None
    recorded_by_staff_profile_id: Id


class SupportSessionIn(Contract):
    """`SupportSessionInput`: strict JSON types; errors carry field paths only (never the submitted values)."""

    model_config = STRICT_IN
    goal_id: InId | None
    date: date
    minutes: Annotated[StrictInt, Field(ge=1, le=600)]
    note: InNote | None

    @field_validator("date", mode="before")
    @classmethod
    def _date(cls, value: object) -> object:
        return _iso_date(value)


class GoalProgressIn(Contract):
    """`GoalProgressInput`: strict JSON types; errors carry field paths only (never the submitted values)."""

    model_config = STRICT_IN
    recorded_on: date
    rating: Rating
    note: InNote | None

    @field_validator("recorded_on", mode="before")
    @classmethod
    def _recorded_on(cls, value: object) -> object:
        return _iso_date(value)
