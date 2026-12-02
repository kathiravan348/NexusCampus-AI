"""Frozen M32 wire shapes from contracts/src/assignments.ts (D96) and submission input parsing."""

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal, Self

from pydantic import (
    AnyUrl,
    BeforeValidator,
    ConfigDict,
    Field,
    StrictBool,
    StrictFloat,
    StrictInt,
    StrictStr,
    StringConstraints,
    TypeAdapter,
    ValidationError,
    field_validator,
    model_validator,
)
from pydantic.alias_generators import to_camel

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.schemas import Contract

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
UuidText = Annotated[
    StrictStr,
    StringConstraints(pattern=r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"),
]
SubmissionKind = Literal["text", "file", "audio", "photo", "link"]
AssignmentStatus = Literal["draft", "published", "closed", "archived"]
SubmissionStatus = Literal["draft", "submitted", "late", "returned", "resubmission_requested"]
CapabilityTier = Literal["fast", "balanced", "reasoning", "embedding", "multimodal"]
AiDecision = Literal["pending", "accepted", "edited", "rejected"]
PeerReviewStatus = Literal["assigned", "submitted"]
OriginalityStatus = Literal["pending", "ready", "failed", "not_configured"]
RubricCode = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)]
RubricScores = dict[RubricCode, Annotated[StrictInt, Field(ge=0, le=10)]]

_URL = TypeAdapter(AnyUrl)


def _number(value: object) -> object:
    if isinstance(value, Decimal) or (isinstance(value, int) and not isinstance(value, bool)):
        return float(value)
    return value


Number = Annotated[StrictFloat, BeforeValidator(_number)]


def _halves(value: float | None) -> bool:
    return value is None or (value * 2).is_integer()


def _https_url(value: str) -> str:
    if not value or any(ch.isspace() or ord(ch) < 32 for ch in value):
        raise ValueError("must be an https URL")
    parsed = _URL.validate_python(value)
    if parsed.scheme != "https" or not parsed.host:
        raise ValueError("must be an https URL")
    return value


def _plain_file_name(value: str) -> str:
    trimmed = value.strip()
    if (
        not 1 <= len(value) <= 200
        or not trimmed
        or trimmed in (".", "..")
        or any(ch in "/:\\" or ord(ch) < 32 for ch in value)
    ):
        raise ValueError("fileName must be a plain file name")
    return value


class Record(Contract):
    id: Id
    tenant_id: Id


class PeerReviewSettingsOut(Contract):
    reviews_per_submission: Annotated[int, Field(ge=1, le=5)]
    anonymous: bool
    due_at: datetime


class AssignmentOut(Record):
    course_space_id: Id
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    instructions: Annotated[str, StringConstraints(strip_whitespace=True, max_length=10000)]
    outcome_ids: list[Id]
    assessment_id: Id | None
    rubric_id: Id | None
    max_marks: Annotated[Number, Field(ge=1, le=1000)] | None
    submission_kinds: Annotated[list[SubmissionKind], Field(min_length=1, max_length=5)]
    open_at: datetime
    due_at: datetime
    late_until: datetime | None
    group_work: bool
    peer_review: PeerReviewSettingsOut | None
    originality_check: bool
    status: AssignmentStatus
    created_by_staff_profile_id: Id
    created_at: datetime
    updated_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        if not _halves(self.max_marks):
            raise ValueError("maxMarks must be a multiple of 0.5")
        if self.updated_at < self.created_at or self.due_at <= self.open_at:
            raise ValueError("invalid assignment timestamps")
        if self.late_until is not None and self.late_until < self.due_at:
            raise ValueError("lateUntil is before dueAt")
        if self.peer_review is not None and self.peer_review.due_at <= self.due_at:
            raise ValueError("peer reviews are due after the assignment")
        return self


class SubmissionFileOut(Contract):
    file_name: str
    content_type: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    size_bytes: Annotated[int, Field(ge=1, le=100_000_000)]

    @field_validator("file_name")
    @classmethod
    def _file_name(cls, value: str) -> str:
        return _plain_file_name(value)


class AssignmentSubmissionOut(Record):
    assignment_id: Id
    learner_id: Id
    group_learner_ids: list[Id]
    attempt: Annotated[int, Field(ge=1)]
    status: SubmissionStatus
    text: Annotated[str, Field(max_length=20000)] | None
    files: Annotated[list[SubmissionFileOut], Field(max_length=10)]
    link_url: str | None
    submitted_at: datetime | None
    client_id: UuidText
    device_id: Id | None
    created_at: datetime
    updated_at: datetime

    @field_validator("link_url")
    @classmethod
    def _link(cls, value: str | None) -> str | None:
        return None if value is None else _https_url(value)


class SubmissionIn(Contract):
    model_config = ConfigDict(hide_input_in_errors=True, validate_by_alias=True, validate_by_name=False)
    client_id: UuidText
    text: Annotated[StrictStr, Field(max_length=20000)] | None
    link_url: StrictStr | None
    submit: StrictBool

    @field_validator("text")
    @classmethod
    def _text(cls, value: str | None) -> str | None:
        # The frozen limit counts UTF-16 code units (zod `.max`); PostgreSQL text cannot hold NUL.
        if value is not None and ("\x00" in value or len(value.encode("utf-16-le")) // 2 > 20000):
            raise ValueError("text is too long or not storable")
        return value

    @field_validator("link_url")
    @classmethod
    def _link(cls, value: str | None) -> str | None:
        return None if value is None else _https_url(value)


class SubmissionFeedbackOut(Record):
    submission_id: Id
    marks: Annotated[Number, Field(ge=0)] | None
    rubric_scores: RubricScores | None
    comment: Annotated[str, StringConstraints(strip_whitespace=True, max_length=5000)] | None
    marked_by_staff_profile_id: Id
    marked_at: datetime
    released_at: datetime | None

    @model_validator(mode="after")
    def _rules(self) -> Self:
        if not _halves(self.marks):
            raise ValueError("marks must be a multiple of 0.5")
        if self.released_at is not None and self.released_at < self.marked_at:
            raise ValueError("releasedAt is before markedAt")
        return self


class AiMarkingSuggestionOut(Record):
    submission_id: Id
    ai_generated: Literal[True]
    tier: CapabilityTier
    suggested_marks: Annotated[Number, Field(ge=0)] | None
    suggested_rubric_scores: RubricScores | None
    reasons: Annotated[
        list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]],
        Field(min_length=1, max_length=10),
    ]
    created_at: datetime
    decision: AiDecision
    decided_by_staff_profile_id: Id | None
    decided_at: datetime | None

    @model_validator(mode="after")
    def _rules(self) -> Self:
        if not _halves(self.suggested_marks):
            raise ValueError("suggestedMarks must be a multiple of 0.5")
        decided = self.decision != "pending"
        if decided != (self.decided_by_staff_profile_id is not None) or decided != (self.decided_at is not None):
            raise ValueError("decided fields must match decision")
        if self.decided_at is not None and self.decided_at < self.created_at:
            raise ValueError("decidedAt is before createdAt")
        return self


class PeerReviewOut(Record):
    assignment_id: Id
    submission_id: Id
    reviewer_learner_id: Id | None
    anonymous: bool
    status: PeerReviewStatus
    rubric_scores: RubricScores | None
    comment: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] | None
    submitted_at: datetime | None

    @model_validator(mode="after")
    def _rules(self) -> Self:
        if (self.status == "submitted") != (self.submitted_at is not None):
            raise ValueError("submittedAt must match status")
        if not self.anonymous and self.reviewer_learner_id is None:
            raise ValueError("only an anonymous review may hide its reviewer")
        return self


class OriginalitySignalOut(Record):
    submission_id: Id
    provider: Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_-]{1,31}$")]
    status: OriginalityStatus
    similarity_bps: Annotated[int, Field(ge=0, le=10000)] | None
    external_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)] | None
    checked_at: datetime | None

    @model_validator(mode="after")
    def _rules(self) -> Self:
        if (self.status == "ready") != (self.similarity_bps is not None):
            raise ValueError("similarityBps must match ready status")
        if (self.status in ("ready", "failed")) != (self.checked_at is not None):
            raise ValueError("checkedAt must match ready or failed status")
        return self


def parse_submission(body: bytes) -> SubmissionIn:
    """`400` with field paths only (never submitted text or link values, V-7)."""
    try:
        return SubmissionIn.model_validate_json(body or b"null")
    except ValidationError as exc:
        paths = [
            "" if issue["type"] == "extra_forbidden" or not issue["loc"] else to_camel(str(issue["loc"][0]))
            for issue in exc.errors(include_input=False)
        ]
        details = [ApiErrorDetail(path=path, message="Invalid submission field") for path in paths]
        raise ApiError(400, "invalid_request", "The request is not valid.", details) from None
