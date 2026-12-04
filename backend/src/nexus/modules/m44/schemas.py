"""The frozen M44 survey and outbox wire shapes."""

from datetime import datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import (
    AfterValidator,
    BeforeValidator,
    Field,
    StrictStr,
    StringConstraints,
    ValidationError,
    model_validator,
)

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.schemas import Contract
from nexus.core.validation import check
from nexus.modules.m41.schemas import ClientId
from nexus.modules.m44.models import SurveyQuestion


def _storable(value: str) -> str:
    if "\0" in value:
        raise ValueError("Invalid character")
    value.encode("utf-8")
    return value


def _whole_number(value: object) -> object:
    # JSON numbers have one numeric type in the TypeScript contract.
    return int(value) if isinstance(value, float) and value.is_integer() else value


Id = Annotated[StrictStr, StringConstraints(min_length=1, max_length=128), AfterValidator(_storable)]
Minimum = Annotated[int, Field(ge=3, le=50)]
PositionValue = Annotated[int, Field(strict=True, ge=0, le=2**53 - 1), BeforeValidator(_whole_number)]
RatingValue = Annotated[int, Field(strict=True, ge=1, le=2**53 - 1), BeforeValidator(_whole_number)]
AnswerText = Annotated[StrictStr, StringConstraints(strip_whitespace=True, max_length=2000), AfterValidator(_storable)]
Anonymity = Literal["anonymous", "confidential", "named"]


class Question(Contract):
    id: Id
    prompt: Annotated[str, StringConstraints(min_length=1, max_length=500)]
    required: bool


class RatingQuestion(Question):
    type: Literal["rating"]
    scale_max: Literal[3, 5, 7, 10]


class ChoiceQuestion(Question):
    type: Literal["single_choice", "multiple_choice"]
    options: Annotated[list[str], Field(min_length=2, max_length=10)]


class TextQuestion(Question):
    type: Literal["text"]
    max_length: Annotated[int, Field(ge=1, le=2000)]


SurveyQuestionOut = Annotated[RatingQuestion | ChoiceQuestion | TextQuestion, Field(discriminator="type")]


class SurveyOut(Contract):
    id: Id
    tenant_id: Id
    institution_id: Id
    title: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    kind: Literal["course_feedback", "faculty_feedback", "parent", "staff", "general"]
    audience: Literal["learners", "guardians", "staff"]
    target_class_group_ids: Annotated[list[Id], Field(max_length=50)]
    target_course_space_ids: Annotated[list[Id], Field(max_length=50)]
    subject_staff_profile_id: Id | None
    anonymity: Anonymity
    min_responses_to_show: Minimum
    opens_at: datetime
    closes_at: datetime
    status: Literal["draft", "open", "closed", "archived"]
    questions: Annotated[list[SurveyQuestionOut], Field(min_length=1, max_length=50)]
    created_by_staff_profile_id: Id
    created_at: datetime
    updated_at: datetime


class SurveyAnswerWire(Contract):
    question_id: Id
    rating: RatingValue | None
    option_indexes: Annotated[list[PositionValue], Field(max_length=10)]
    text: AnswerText | None

    @model_validator(mode="after")
    def _answer(self) -> Self:
        check(len(set(self.option_indexes)) == len(self.option_indexes), "Duplicate indexes")
        check(sum((self.rating is not None, bool(self.option_indexes), self.text is not None)) == 1, "Invalid answer")
        return self


def answer_fits(question: SurveyQuestion, answer: SurveyAnswerWire) -> bool:
    if question.type == "rating":
        return answer.rating is not None and question.scale_max is not None and answer.rating <= question.scale_max
    if question.type == "text":
        return (
            answer.text is not None
            and question.max_length is not None
            and len(answer.text.encode("utf-16-le")) // 2 <= question.max_length
        )
    indexes = answer.option_indexes
    return (
        bool(indexes)
        and (question.type != "single_choice" or len(indexes) == 1)
        and all(index < len(question.options or ()) for index in indexes)
    )


class ResponseAnswers(Contract):
    device_id: Id | None
    answers: Annotated[list[SurveyAnswerWire], Field(min_length=1, max_length=50)]

    @model_validator(mode="after")
    def _questions(self) -> Self:
        check(len({answer.question_id for answer in self.answers}) == len(self.answers), "Duplicate questions")
        return self


class SurveyResponseIn(ResponseAnswers):
    client_id: ClientId


class SurveyResponseOut(ResponseAnswers):
    id: Id
    tenant_id: Id
    survey_id: Id
    respondent_profile_id: Id | None
    anonymous: bool
    submitted_at: datetime
    client_id: UUID


class SurveysAnsweredOut(Contract):
    survey_ids: Annotated[list[Id], Field(max_length=500)]


class QuestionResultOut(Contract):
    survey_id: Id
    question_id: Id
    min_responses_to_show: Minimum
    response_count: Annotated[int, Field(ge=0)]
    suppressed: bool
    distribution: dict[str, int] | None
    average: Annotated[float, Field(ge=0)] | None


class SurveyThemeOut(Contract):
    label: Annotated[str, StringConstraints(min_length=1, max_length=100)]
    mention_count: Annotated[int, Field(ge=1)]
    sentiment: Literal["positive", "neutral", "negative", "mixed"]


class ThemeSummaryOut(Contract):
    id: Id
    tenant_id: Id
    survey_id: Id
    question_id: Id | None
    ai_generated: Literal[True]
    tier: Literal["fast", "balanced", "reasoning", "embedding", "multimodal"]
    themes: Annotated[list[SurveyThemeOut], Field(min_length=1, max_length=20)]
    summary: Annotated[str, StringConstraints(min_length=1, max_length=3000)]
    based_on_responses: Annotated[int, Field(ge=1)]
    status: Literal["draft", "published"]
    published_by_staff_profile_id: Id | None
    published_at: datetime | None


def parse_response(body: bytes) -> SurveyResponseIn:
    try:
        return SurveyResponseIn.model_validate_json(body, by_alias=True, by_name=False)
    except ValidationError as exc:
        paths = dict.fromkeys(
            ".".join(
                str(part)
                for part in issue["loc"]
                if isinstance(part, int)
                or part in {"clientId", "deviceId", "answers", "questionId", "rating", "optionIndexes", "text"}
            )
            or ("answers" if issue["type"] == "value_error" and not issue["loc"] else "body")
            for issue in exc.errors(include_input=False)
        )
        details = [ApiErrorDetail(path=path, message="Invalid survey field") for path in paths]
        raise ApiError(422, "invalid_request", "The request is not valid.", details) from None
