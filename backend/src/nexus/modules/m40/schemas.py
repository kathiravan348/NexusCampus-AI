"""Wire shapes from the frozen M40 contracts."""

from datetime import date, datetime
from typing import Annotated, Literal, Self

from pydantic import ConfigDict, Field, StrictStr, StringConstraints, ValidationError, model_validator

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.schemas import Contract
from nexus.core.validation import check
from nexus.modules.m35.schemas import TutorSourceOut
from nexus.modules.m40.models import ACADEMIC_CODE

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Tier = Literal["fast", "balanced", "reasoning", "embedding", "multimodal"]
PercentBps = Annotated[int, Field(ge=0, le=10000)]
Score = Annotated[float, Field(multiple_of=0.01, allow_inf_nan=False)]
Maximum = Annotated[float, Field(ge=0.01, multiple_of=0.01, allow_inf_nan=False)]
AnswerText = Annotated[StrictStr, StringConstraints(strip_whitespace=True, min_length=1, max_length=8000)]


def _unique(values: list[str]) -> bool:
    return len(set(values)) == len(values)


class TestSeriesOut(Contract):
    id: Id
    tenant_id: Id
    institution_id: Id
    code: Annotated[str, StringConstraints(pattern=ACADEMIC_CODE)]
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    target_exam: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    class_group_ids: Annotated[list[Id], Field(min_length=1, max_length=50)]
    test_ids: Annotated[list[Id], Field(min_length=1, max_length=100)]
    status: Literal["draft", "active", "completed"]
    created_at: datetime
    updated_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(self.updated_at >= self.created_at, "Invalid update time")
        check(_unique(self.class_group_ids) and _unique(self.test_ids), "Ids must be unique")
        return self


class Scored(Contract):
    score_points: Score
    max_points: Maximum

    @model_validator(mode="after")
    def _points(self) -> Self:
        check(abs(self.score_points) <= self.max_points, "Score is outside the maximum")
        return self


class SectionScoreOut(Scored):
    section_id: Id


class TestRankOut(Scored):
    tenant_id: Id
    series_id: Id
    test_id: Id
    learner_id: Id
    participants: Annotated[int, Field(ge=1)]
    rank: Annotated[int, Field(ge=1)]
    percentile_bps: PercentBps
    section_scores: Annotated[list[SectionScoreOut], Field(max_length=20)]
    published_at: datetime

    @model_validator(mode="after")
    def _ranking(self) -> Self:
        check(self.rank <= self.participants, "Rank is above the number of participants")
        check(_unique([section.section_id for section in self.section_scores]), "Section ids must be unique")
        return self


class DoubtOut(Contract):
    id: Id
    tenant_id: Id
    learner_id: Id
    course_space_id: Id | None
    question_item_id: Id | None
    subject_id: Id | None
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]
    attachment_count: Annotated[int, Field(ge=0, le=5)]
    status: Literal["open", "ai_answered", "answered", "closed"]
    client_id: str
    device_id: Id | None
    created_at: datetime


class DoubtAnswerOut(Contract):
    id: Id
    tenant_id: Id
    doubt_id: Id
    kind: Literal["ai", "staff"]
    text: AnswerText
    ai_generated: bool
    tier: Tier | None
    sources: Annotated[list[TutorSourceOut], Field(max_length=10)]
    answered_by_staff_profile_id: Id | None
    verified_by_staff_profile_id: Id | None
    created_at: datetime

    @model_validator(mode="after")
    def _authorship(self) -> Self:
        ai = self.kind == "ai"
        check(
            ai == self.ai_generated == (self.tier is not None) == bool(self.sources)
            and ai == (self.answered_by_staff_profile_id is None)
            and (ai or self.verified_by_staff_profile_id is None),
            "Invalid answer authorship",
        )
        return self


class DoubtAnswerIn(Contract):
    model_config = ConfigDict(hide_input_in_errors=True)
    text: AnswerText


class WeakTopicOut(Contract):
    outcome_id: Id
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
    suggested_item_count: Annotated[int, Field(ge=1, le=50)]


class WeakTopicPlanOut(Contract):
    id: Id
    tenant_id: Id
    learner_id: Id
    series_id: Id
    ai_generated: Literal[True]
    tier: Tier
    topics: Annotated[list[WeakTopicOut], Field(min_length=1, max_length=10)]
    status: Literal["draft", "shared"]
    shared_by_staff_profile_id: Id | None
    shared_at: datetime | None
    created_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(_unique([topic.outcome_id for topic in self.topics]), "Outcomes must be unique")
        check(
            (self.status == "shared") == (self.shared_by_staff_profile_id is not None) == (self.shared_at is not None),
            "Invalid sharing state",
        )
        return self


class ParentReportOut(Contract):
    id: Id
    tenant_id: Id
    learner_id: Id
    series_id: Id
    period_start: date
    period_end: date
    tests_taken: Annotated[int, Field(ge=0)]
    average_percentile_bps: PercentBps | None
    attendance_bps: PercentBps | None
    teacher_comment: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] | None
    status: Literal["draft", "sent"]
    sent_by_staff_profile_id: Id | None
    sent_at: datetime | None

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(self.period_end >= self.period_start, "Invalid period end")
        check(
            (self.status == "sent") == (self.sent_by_staff_profile_id is not None) == (self.sent_at is not None),
            "Invalid sending state",
        )
        return self


def parse_answer(body: bytes) -> DoubtAnswerIn:
    try:
        return DoubtAnswerIn.model_validate_json(body)
    except ValidationError as exc:
        paths = [
            "text" if issue["loc"] == ("text",) and issue["type"] != "extra_forbidden" else "body"
            for issue in exc.errors(include_input=False)
        ]
        details = [ApiErrorDetail(path=path, message="Invalid test prep field") for path in paths]
        raise ApiError(422, "invalid_request", "The request is not valid.", details) from None
