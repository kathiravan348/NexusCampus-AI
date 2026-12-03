"""Frozen M46 wire shapes from contracts/src/analytics.ts (D96, NEX-290). The snapshot's row id and the replay keys are
server-only and never fields. Cross-field rules follow the contract's refines; input errors report paths only."""

import re
from datetime import date, datetime
from typing import Annotated, Literal, Self

from pydantic import ConfigDict, Field, StrictStr, StringConstraints, field_validator, model_validator

from nexus.core.schemas import Contract
from nexus.core.validation import check

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
InId = Annotated[StrictStr, StringConstraints(min_length=1, max_length=128)]
Count = Annotated[int, Field(ge=0)]
Bps = Annotated[int, Field(ge=0, le=10000)]
Level = Literal["low", "medium", "high"]
ReviewStatus = Literal["open", "confirmed", "dismissed"]
Kind = Literal["meeting", "tutoring", "family_contact", "learning_plan", "counselling_referral", "other"]
Status = Literal["planned", "in_progress", "completed", "cancelled"]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Plan = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
Outcome = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
LEVELS: tuple[Level, ...] = ("low", "medium", "high")
ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
STRICT_IN = ConfigDict(hide_input_in_errors=True, validate_by_alias=True, validate_by_name=False)


def _iso_date(value: object) -> object:
    # `z.iso.date()`: `YYYY-MM-DD` text only, or null where the field allows it.
    if value is not None and (not isinstance(value, str) or not ISO_DATE.fullmatch(value)):
        raise ValueError("Expected an ISO date")
    return value


class EngagementSnapshotOut(Contract):
    tenant_id: Id
    learner_id: Id
    course_space_id: Id | None
    period_start: date
    period_end: date
    logins: Count
    active_minutes: Count
    items_completed: Count
    submissions_on_time: Count
    submissions_late: Count
    submissions_missing: Count
    attendance_bps: Bps | None
    average_score_bps: Bps | None
    computed_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(self.period_end >= self.period_start, "periodEnd is before periodStart")
        return self


class RiskFactorOut(Contract):
    code: Literal["attendance_drop", "missing_work", "late_work", "low_scores", "score_decline", "low_engagement"]
    weight_bps: Annotated[int, Field(ge=1, le=10000)]
    detail: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
    # Never health (M61) or safeguarding (M62).
    source_module: Literal["M17", "M20", "M30", "M32", "M33", "M35"]


class RiskScoreOut(Contract):
    id: Id
    tenant_id: Id
    learner_id: Id
    ai_generated: Literal[True]
    tier: Literal["fast", "balanced", "reasoning", "embedding", "multimodal"]
    model_version: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]
    score_bps: Bps
    level: Level
    factors: Annotated[list[RiskFactorOut], Field(min_length=1, max_length=8)]
    computed_at: datetime
    valid_until: datetime
    status: ReviewStatus
    reviewed_by_staff_profile_id: Id | None
    reviewed_at: datetime | None
    review_note: Note | None

    @model_validator(mode="after")
    def _rules(self) -> Self:
        weights = [factor.weight_bps for factor in self.factors]
        check(len({factor.code for factor in self.factors}) == len(self.factors), "factor codes must be unique")
        check(sum(weights) <= 10000, "factor weights add up to more than 10000")
        check(weights == sorted(weights, reverse=True), "factors are sorted by weight, highest first")
        reviewed = self.status != "open"
        check(
            reviewed == (self.reviewed_by_staff_profile_id is not None) and reviewed == (self.reviewed_at is not None),
            "a person and a time are recorded exactly when the score is reviewed",
        )
        check(self.valid_until > self.computed_at, "validUntil must be after computedAt")
        check(self.reviewed_at is None or self.reviewed_at >= self.computed_at, "reviewedAt is before computedAt")
        check(self.status != "dismissed" or self.review_note is not None, "a dismissed score needs a note")
        return self


class InterventionOut(Contract):
    id: Id
    tenant_id: Id
    learner_id: Id
    risk_score_id: Id | None
    kind: Kind
    title: Title
    plan: Plan
    owner_staff_profile_id: Id
    created_by_staff_profile_id: Id
    status: Status
    start_on: date
    review_on: date | None
    outcome: Outcome | None
    created_at: datetime
    updated_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(self.updated_at >= self.created_at, "updatedAt is before createdAt")
        check(self.review_on is None or self.review_on >= self.start_on, "reviewOn is before startOn")
        check(self.status != "completed" or self.outcome is not None, "a completed intervention records its outcome")
        return self


class RiskReviewIn(Contract):
    """`RiskReviewInput`: strict JSON types; a dismissal needs a note (path `reviewNote`)."""

    model_config = STRICT_IN
    status: Literal["confirmed", "dismissed"]
    review_note: Annotated[StrictStr, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)] | None


class InterventionCreateIn(Contract):
    """`InterventionCreate`: strict JSON types; `reviewOn` before `startOn` reports `reviewOn`."""

    model_config = STRICT_IN
    learner_id: InId
    risk_score_id: InId | None
    kind: Kind
    title: Annotated[StrictStr, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    plan: Annotated[StrictStr, StringConstraints(strip_whitespace=True, max_length=2000)]
    owner_staff_profile_id: InId
    start_on: date
    review_on: date | None

    @field_validator("start_on", "review_on", mode="before")
    @classmethod
    def _dates(cls, value: object) -> object:
        return _iso_date(value)


class InterventionUpdateIn(Contract):
    """`InterventionUpdate`: strict JSON types; `completed` without an outcome reports `outcome`."""

    model_config = STRICT_IN
    status: Status
    review_on: date | None
    outcome: Annotated[StrictStr, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)] | None

    @field_validator("review_on", mode="before")
    @classmethod
    def _review_on(cls, value: object) -> object:
        return _iso_date(value)
