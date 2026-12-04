"""Wire models for the frozen M42 higher-ed contracts."""

from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import ConfigDict, Field, StringConstraints, ValidationError

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.schemas import Contract

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Credits = Annotated[float, Field(ge=0, le=600, multiple_of=0.5)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
LongText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
Decision = Literal["confirmed", "waitlisted", "rejected"]


class HigherEdOut(Contract):
    id: Id
    tenant_id: Id


class ProgramRequirementOut(HigherEdOut):
    program_id: Id
    name: Name
    category: Literal["core", "elective", "open_elective", "ability_enhancement", "skill", "project", "other"]
    credit_system: Literal["cbcs", "ects", "semester_hours", "custom"]
    min_credits: Credits
    max_credits: Credits | None
    subject_ids: Annotated[list[Id], Field(max_length=200)]
    effective_from_year_id: Id


class RegistrationWindowOut(HigherEdOut):
    program_id: Id
    year_level_id: Id | None
    academic_year_id: Id
    period_id: Id | None
    opens_at: datetime
    closes_at: datetime
    min_credits: Credits
    max_credits: Credits
    status: Literal["draft", "open", "closed"]


class ElectiveChoiceOut(Contract):
    subject_offering_id: Id
    priority: Annotated[int, Field(ge=1, le=20)]


class ElectiveRegistrationOut(HigherEdOut):
    window_id: Id
    learner_id: Id
    choices: Annotated[list[ElectiveChoiceOut], Field(min_length=1, max_length=20)]
    status: Literal["submitted", "confirmed", "waitlisted", "rejected", "withdrawn"]
    decided_by_staff_profile_id: Id | None
    decided_at: datetime | None
    client_id: UUID
    submitted_at: datetime


class RegistrationDecisionIn(Contract):
    model_config = ConfigDict(hide_input_in_errors=True)
    status: Decision


class RequirementProgressOut(Contract):
    requirement_id: Id
    credits_earned: Credits
    credits_required: Credits
    satisfied: bool


class DegreeAuditOut(HigherEdOut):
    learner_id: Id
    program_id: Id
    computed_at: datetime
    credits_earned: Credits
    credits_required: Credits
    gpa: Annotated[float, Field(ge=0)] | None
    gpa_scale: Literal[4, 5, 10]
    requirements: Annotated[list[RequirementProgressOut], Field(min_length=1, max_length=50)]
    eligible_to_graduate: bool


class ThesisMilestoneOut(Contract):
    name: Name
    due_on: date
    completed_on: date | None


class ThesisOut(HigherEdOut):
    learner_id: Id
    title: LongText
    supervisor_staff_profile_ids: Annotated[list[Id], Field(min_length=1, max_length=3)]
    stage: Literal["proposal", "in_progress", "submitted", "under_examination", "revisions", "accepted", "withdrawn"]
    milestones: Annotated[list[ThesisMilestoneOut], Field(max_length=20)]
    external_examiner_name: Name | None
    originality_signal_id: Id | None
    created_at: datetime
    updated_at: datetime


class PathAdviceSuggestionOut(Contract):
    subject_id: Id
    reason: LongText


class PathAdviceOut(HigherEdOut):
    learner_id: Id
    ai_generated: Literal[True]
    tier: Literal["fast", "balanced", "reasoning", "embedding", "multimodal"]
    suggestions: Annotated[list[PathAdviceSuggestionOut], Field(min_length=1, max_length=10)]
    warnings: Annotated[list[LongText], Field(max_length=5)]
    status: Literal["draft", "reviewed"]
    reviewed_by_staff_profile_id: Id | None
    reviewed_at: datetime | None
    created_at: datetime


def parse_decision(body: bytes) -> RegistrationDecisionIn:
    try:
        return RegistrationDecisionIn.model_validate_json(body)
    except ValidationError as exc:
        paths = [
            "status" if issue["loc"] == ("status",) and issue["type"] != "extra_forbidden" else "body"
            for issue in exc.errors(include_input=False)
        ]
        details = [ApiErrorDetail(path=path, message="Invalid higher education field") for path in dict.fromkeys(paths)]
        raise ApiError(422, "invalid_request", "The request is not valid.", details) from None
