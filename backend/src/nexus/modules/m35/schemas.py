"""Frozen M35 wire shapes from contracts/src/tutor.ts (D96, NEX-286). The server-only replay key is never a field.

Tutor answers are always labelled AI (`aiGenerated: true`) and cite at least one source unless blocked (A-5)."""

from datetime import datetime
from typing import Annotated, Literal, Self

from pydantic import (
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
    StrictStr,
    StringConstraints,
    field_validator,
    model_validator,
)

from nexus.core.schemas import Contract
from nexus.core.validation import check, is_locale

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
InId = Annotated[StrictStr, StringConstraints(min_length=1, max_length=128)]
MasteryLevel = Literal["not_started", "emerging", "developing", "secure", "mastered"]
StepKind = Literal["content", "test", "practice", "assignment", "live_session"]
StepStatus = Literal["locked", "available", "done", "skipped"]
TutorMode = Literal["hints_only", "explain", "socratic"]
TutorAudience = Literal["children", "teens", "adults"]
CapabilityTier = Literal["fast", "balanced", "reasoning", "embedding", "multimodal"]
SafetyCategory = Literal["self_harm", "violence", "sexual", "personal_data", "off_topic", "academic_integrity"]
ModuleId = Annotated[str, StringConstraints(pattern=r"^[MP](0[1-9]|[1-9]\d)$")]
RecordType = Annotated[str, StringConstraints(pattern=r"^[a-z][a-zA-Z0-9]*$")]
SOURCE_IDS_MAX = 200


def _unique(values: list[str]) -> bool:
    return len(set(values)) == len(values)


class MasteryRecordOut(Contract):
    tenant_id: Id
    learner_id: Id
    outcome_id: Id
    level: MasteryLevel
    score_bps: Annotated[int, Field(ge=0, le=10000)]
    evidence_count: Annotated[int, Field(ge=0)]
    last_evidence_at: datetime | None
    updated_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check((self.level == "not_started") == (self.evidence_count == 0), "not_started exactly without evidence")
        check(
            self.evidence_count > 0 or (self.score_bps == 0 and self.last_evidence_at is None),
            "a record without evidence has no score or evidence time",
        )
        check(self.evidence_count == 0 or self.last_evidence_at is not None, "evidence needs a last evidence time")
        return self


class LearningPathStepOut(Contract):
    id: Id
    order: Annotated[int, Field(ge=1)]
    kind: StepKind
    ref_id: Id
    outcome_id: Id | None
    status: StepStatus
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]


class LearningPathOut(Contract):
    id: Id
    tenant_id: Id
    learner_id: Id
    course_space_id: Id
    source: Literal["teacher", "adaptive"]
    assigned_by_staff_profile_id: Id | None
    status: Literal["active", "paused", "completed"]
    steps: Annotated[list[LearningPathStepOut], Field(min_length=1, max_length=100)]
    created_at: datetime
    updated_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(self.updated_at >= self.created_at, "updatedAt is before createdAt")
        check(
            (self.source == "teacher") == (self.assigned_by_staff_profile_id is not None),
            "assignedByStaffProfileId is set exactly for a teacher-assigned path",
        )
        check(_unique([step.id for step in self.steps]), "step ids must be unique")
        check(len({step.order for step in self.steps}) == len(self.steps), "step orders must be unique")
        return self


class TutorSettingsOut(Contract):
    tenant_id: Id
    course_space_id: Id
    enabled: bool
    mode: TutorMode
    audience: TutorAudience
    source_content_ids: Annotated[list[Id], Field(max_length=SOURCE_IDS_MAX)]
    daily_message_limit: Annotated[int, Field(ge=1, le=200)]
    transcripts_visible_to_staff: bool
    updated_by_staff_profile_id: Id
    updated_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(_unique(self.source_content_ids), "ids must be unique")
        return self


class TutorSettingsIn(Contract):
    """`TutorSettingsInput`: strict JSON types, field paths only in errors."""

    model_config = ConfigDict(hide_input_in_errors=True, validate_by_alias=True, validate_by_name=False)
    enabled: StrictBool
    mode: TutorMode
    audience: TutorAudience
    source_content_ids: Annotated[list[InId], Field(max_length=SOURCE_IDS_MAX)]
    daily_message_limit: Annotated[StrictInt, Field(ge=1, le=200)]
    transcripts_visible_to_staff: StrictBool

    @field_validator("source_content_ids")
    @classmethod
    def _ids(cls, value: list[str]) -> list[str]:
        check(_unique(value), "ids must be unique")
        return value


class TutorSessionOut(Contract):
    id: Id
    tenant_id: Id
    learner_id: Id
    course_space_id: Id
    learner_is_minor: bool
    consent_id: Id | None
    status: Literal["open", "closed"]
    started_at: datetime
    ended_at: datetime | None
    message_count: Annotated[int, Field(ge=0)]
    transcripts_visible_to_staff: bool
    flagged_for_review: bool

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(not self.learner_is_minor or self.consent_id is not None, "a minor's session needs a guardian's consent")
        check((self.status == "closed") == (self.ended_at is not None), "endedAt is set exactly when closed")
        check(self.ended_at is None or self.ended_at >= self.started_at, "endedAt is before startedAt")
        return self


class TutorSourceOut(Contract):
    """`AssistSource`: the record an answer is grounded in."""

    module_id: ModuleId
    record_type: RecordType
    record_id: Id
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


class LearnerMessageOut(Contract):
    id: Id
    tenant_id: Id
    session_id: Id
    created_at: datetime
    role: Literal["learner"]
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class TutorAnswerOut(Contract):
    id: Id
    tenant_id: Id
    session_id: Id
    created_at: datetime
    role: Literal["tutor"]
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=8000)]
    ai_generated: Literal[True]
    tier: CapabilityTier
    sources: Annotated[list[TutorSourceOut], Field(max_length=10)]
    locale: str
    blocked: bool
    safety_category: SafetyCategory | None
    feedback: Literal["helpful", "not_helpful"] | None

    @field_validator("locale")
    @classmethod
    def _locale(cls, value: str) -> str:
        check(is_locale(value), "Must be a canonical BCP 47 locale, e.g. en-IN")
        return value

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(self.blocked == (self.safety_category is not None), "safetyCategory is set exactly when blocked")
        check(self.blocked or len(self.sources) > 0, "an answer cites at least one source (A-5)")
        return self


TutorMessageOut = Annotated[LearnerMessageOut | TutorAnswerOut, Field(discriminator="role")]
