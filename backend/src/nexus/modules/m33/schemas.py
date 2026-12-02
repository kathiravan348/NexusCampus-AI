"""Frozen M33 wire shapes from contracts/src/questions.ts and online-tests.ts (D96, NEX-284, NEX-303)."""

import math
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal, Self

from pydantic import (
    AfterValidator,
    BeforeValidator,
    ConfigDict,
    Field,
    StrictBool,
    StrictFloat,
    StrictInt,
    StrictStr,
    StringConstraints,
    field_validator,
    model_validator,
)

from nexus.core.schemas import Contract
from nexus.core.validation import check, is_locale

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
AcademicCode = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$")]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
OptionId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,32}$")]
UuidText = Annotated[
    StrictStr,
    StringConstraints(pattern=r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"),
]
QuestionKind = Literal["single_choice", "multiple_choice", "true_false", "short_text", "numeric", "essay", "order"]
QuestionDifficulty = Literal["easy", "medium", "hard"]
QuestionStatus = Literal["draft", "in_review", "approved", "retired"]
QuestionSource = Literal["manual", "ai_generated"]
OnlineTestMode = Literal["practice", "graded", "adaptive"]
OnlineTestStatus = Literal["draft", "scheduled", "open", "closed", "archived"]
ShowResults = Literal["immediately", "after_close", "manual"]
TestAttemptStatus = Literal["in_progress", "submitted", "auto_submitted", "marked", "released"]

# (min_options, max_options, min_correct, max_correct) per question kind.
KIND_LIMITS: dict[QuestionKind, tuple[int, int, int, int]] = {
    "single_choice": (2, 10, 1, 1),
    "multiple_choice": (2, 10, 1, 10),
    "order": (2, 10, 0, 0),
    "true_false": (2, 2, 1, 1),
    "short_text": (0, 0, 0, 0),
    "numeric": (0, 0, 0, 0),
    "essay": (0, 0, 0, 0),
}


def _number(value: object) -> object:
    if isinstance(value, Decimal) or (isinstance(value, int) and not isinstance(value, bool)):
        return float(value)
    return value


Number = Annotated[StrictFloat, BeforeValidator(_number)]


def _unique(limit: int, minimum: int = 0) -> AfterValidator:
    def _validate(values: list[str]) -> list[str]:
        check(minimum <= len(values) <= limit and len(set(values)) == len(values), "ids must be unique")
        return values

    return AfterValidator(_validate)


UniqueIds20 = Annotated[list[Id], _unique(20)]
UniqueIds1To20 = Annotated[list[Id], _unique(20, minimum=1)]
UniqueIds1To10 = Annotated[list[Id], _unique(10, minimum=1)]
UniqueIds200 = Annotated[list[Id], _unique(200)]
UniqueOptions10 = Annotated[list[OptionId], _unique(10)]


def _halves(value: float | None) -> bool:
    return value is None or (math.isfinite(value) and (value * 2).is_integer())


def _cents(value: float | None) -> bool:
    if value is None:
        return True
    if not math.isfinite(value):
        return False
    scaled = Decimal(str(value)) * 100
    return scaled == scaled.to_integral_value()


class Record(Contract):
    id: Id
    tenant_id: Id


class QuestionBankOut(Record):
    institution_id: Id | None
    code: AcademicCode
    name: Name
    subject_ids: UniqueIds20
    editor_staff_profile_ids: UniqueIds1To20
    created_at: datetime
    updated_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(self.updated_at >= self.created_at, "updatedAt is before createdAt")
        return self


class QuestionOptionOut(Contract):
    id: OptionId
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    correct: bool


class NumericAnswerOut(Contract):
    value: Number
    tolerance: Annotated[Number, Field(ge=0)]

    @model_validator(mode="after")
    def _finite(self) -> Self:
        check(math.isfinite(self.value) and math.isfinite(self.tolerance), "numericAnswer must be finite")
        return self


class QuestionItemOut(Record):
    bank_id: Id
    kind: QuestionKind
    stem: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=10000)]
    language: str
    options: Annotated[list[QuestionOptionOut], Field(max_length=10)]
    accepted_answers: Annotated[list[Name], Field(max_length=20)]
    numeric_answer: NumericAnswerOut | None
    max_points: Annotated[Number, Field(ge=0.5, le=100)]
    negative_points: Annotated[Number, Field(ge=0, le=100)]
    difficulty: QuestionDifficulty | None
    outcome_ids: UniqueIds20
    qti_identifier: Name | None
    explanation: Annotated[str, StringConstraints(strip_whitespace=True, max_length=5000)] | None
    source: QuestionSource
    status: QuestionStatus
    version: Annotated[int, Field(ge=1)]
    created_by_profile_id: Id
    created_at: datetime
    updated_at: datetime

    @field_validator("language")
    @classmethod
    def _locale(cls, value: str) -> str:
        check(is_locale(value), "Must be a canonical BCP 47 locale, e.g. en-IN")
        return value

    @model_validator(mode="after")
    def _rules(self) -> Self:
        lo, hi, c_lo, c_hi = KIND_LIMITS[self.kind]
        correct = sum(1 for opt in self.options if opt.correct)
        check(self.updated_at >= self.created_at, "updatedAt is before createdAt")
        check(len({opt.id for opt in self.options}) == len(self.options), "option ids must be unique")
        check(lo <= len(self.options) <= hi, "wrong number of options for this kind")
        check(c_lo <= correct <= c_hi, "wrong number of correct options for this kind")
        check((self.kind == "short_text") == bool(self.accepted_answers), "acceptedAnswers are set for short_text only")
        check((self.kind == "numeric") == (self.numeric_answer is not None), "numericAnswer is set for numeric only")
        check(_halves(self.max_points) and _cents(self.negative_points), "invalid point granularity")
        check(self.negative_points <= self.max_points, "negativePoints is more than maxPoints")
        check(self.negative_points == 0 or self.kind not in ("essay", "order"), "essay and order have no penalty")
        return self


class TestPoolOut(Contract):
    bank_ids: UniqueIds1To10
    outcome_ids: UniqueIds20
    item_count: Annotated[int, Field(ge=1, le=100)]


class TestSectionOut(Contract):
    id: Id
    title: Name
    item_ids: UniqueIds200
    pool: TestPoolOut | None

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(bool(self.item_ids) != (self.pool is not None), "a section has fixed items or a pool, not both")
        return self


class OnlineTestOut(Record):
    course_space_id: Id | None
    assessment_id: Id | None
    title: Name
    mode: OnlineTestMode
    sections: Annotated[list[TestSectionOut], Field(min_length=1, max_length=20)]
    time_limit_minutes: Annotated[int, Field(ge=1, le=600)] | None
    opens_at: datetime
    closes_at: datetime
    attempts_allowed: Annotated[int, Field(ge=1, le=10)] | None
    shuffle_options: bool
    show_results: ShowResults
    pass_mark_bps: Annotated[int, Field(ge=1, le=10000)] | None
    proctored: bool
    status: OnlineTestStatus
    created_at: datetime
    updated_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(self.updated_at >= self.created_at, "updatedAt is before createdAt")
        check(len({sec.id for sec in self.sections}) == len(self.sections), "section ids must be unique")
        check(self.closes_at > self.opens_at, "closesAt must be after opensAt")
        check(self.attempts_allowed is not None or self.mode == "practice", "only practice allows unlimited attempts")
        check(not self.proctored or self.mode != "practice", "a practice test is never proctored")
        check(self.mode != "adaptive" or all(sec.pool is not None for sec in self.sections), "adaptive needs pools")
        return self


class TestAttemptOut(Record):
    test_id: Id
    learner_id: Id
    attempt_number: Annotated[int, Field(ge=1)]
    status: TestAttemptStatus
    started_at: datetime
    submitted_at: datetime | None
    score_points: Number | None
    max_points: Annotated[Number, Field(ge=0.5)]
    client_id: UuidText
    device_id: Id | None

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(_halves(self.max_points) and _cents(self.score_points), "invalid point granularity")
        check((self.status == "in_progress") == (self.submitted_at is None), "submittedAt must match status")
        check(self.submitted_at is None or self.submitted_at >= self.started_at, "submittedAt is before startedAt")
        if self.status == "in_progress":
            check(self.score_points is None, "an in-progress attempt has no score")
        elif self.status in ("marked", "released"):
            check(self.score_points is not None, "a marked or released attempt has a score")
        check(
            self.score_points is None or (-self.max_points <= self.score_points <= self.max_points),
            "scorePoints is outside -maxPoints..maxPoints",
        )
        return self


class TestResponseOut(Record):
    attempt_id: Id
    item_id: Id
    selected_option_ids: UniqueOptions10
    text_answer: Annotated[str, Field(max_length=20000)] | None
    numeric_answer: Number | None
    flagged: bool
    auto_score: Number | None
    manual_score: Number | None
    marked_by_staff_profile_id: Id | None
    answered_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(self.numeric_answer is None or math.isfinite(self.numeric_answer), "numericAnswer must be finite")
        check(_cents(self.auto_score) and _cents(self.manual_score), "scores must be in 0.01 steps")
        check(
            (self.manual_score is not None) == (self.marked_by_staff_profile_id is not None),
            "markedByStaffProfileId must match manualScore",
        )
        return self


class ItemStatisticOut(Contract):
    tenant_id: Id
    item_id: Id
    test_id: Id | None
    responses: Annotated[int, Field(ge=0)]
    facility_bps: Annotated[int, Field(ge=0, le=10000)]
    discrimination: Annotated[Number, Field(ge=-1, le=1)] | None
    option_counts: dict[OptionId, Annotated[StrictInt, Field(ge=0)]]
    computed_at: datetime

    @field_validator("discrimination")
    @classmethod
    def _finite(cls, value: float | None) -> float | None:
        check(value is None or math.isfinite(value), "discrimination must be finite")
        return value


class StartAttemptIn(Contract):
    model_config = ConfigDict(hide_input_in_errors=True, validate_by_alias=True, validate_by_name=False)
    client_id: UuidText


class TestAnswerIn(Contract):
    """`TestAnswerInput`; the text answer is personal data (V-7), so errors carry field paths only."""

    model_config = ConfigDict(hide_input_in_errors=True, validate_by_alias=True, validate_by_name=False)
    selected_option_ids: UniqueOptions10
    text_answer: StrictStr | None
    numeric_answer: Annotated[StrictFloat, Field(allow_inf_nan=False)] | None
    flagged: StrictBool

    @field_validator("text_answer")
    @classmethod
    def _text(cls, value: str | None) -> str | None:
        # The frozen limit counts UTF-16 code units (zod `.max`); PostgreSQL text cannot hold NUL.
        check(value is None or (chr(0) not in value and len(value.encode("utf-16-le")) // 2 <= 20000), "too long")
        return value


class QuestionOptionDeliveryOut(Contract):
    id: OptionId
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class QuestionDeliveryOut(Contract):
    """`QuestionDelivery`: what a learner sees of an item, never the answer key or the explanation (D99)."""

    id: Id
    kind: QuestionKind
    stem: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=10000)]
    language: str
    options: Annotated[list[QuestionOptionDeliveryOut], Field(max_length=10)]
    max_points: Annotated[Number, Field(ge=0.5, le=100)]
    negative_points: Annotated[Number, Field(ge=0, le=100)]


class DeliverySectionOut(Contract):
    id: Id
    title: Name
    items: list[QuestionDeliveryOut]


class AttemptDeliveryOut(Contract):
    attempt: TestAttemptOut
    deadline_at: datetime | None
    sections: list[DeliverySectionOut]
    answers: list[TestResponseOut]
