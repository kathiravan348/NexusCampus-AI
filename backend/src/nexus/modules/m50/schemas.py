"""Response shapes for the frozen M50 appraisal contract."""

from datetime import date, datetime
from typing import Literal, Self

from pydantic import ConfigDict, Field, model_validator

from nexus.core.schemas import Contract


class AppraisalRecordOut(Contract):
    id: str
    tenant_id: str
    created_at: datetime
    updated_at: datetime


class AppraisalCycleOut(AppraisalRecordOut):
    institution_id: str
    name: str
    starts_on: date
    ends_on: date
    self_review_due_on: date
    manager_review_due_on: date
    status: Literal["planned", "open", "closed"]


class StaffGoalOut(AppraisalRecordOut):
    staff_employment_id: str
    appraisal_cycle_id: str | None
    title: str
    due_on: date | None
    status: Literal["draft", "agreed", "achieved", "partly_achieved", "not_achieved", "dropped"]


class ObservationRatingOut(Contract):
    criterion: str = Field(min_length=1, max_length=200)
    score: int = Field(ge=1, le=4)


class StaffObservationOut(AppraisalRecordOut):
    model_config = ConfigDict(hide_input_in_errors=True)

    observed_staff_profile_id: str
    observer_staff_profile_id: str
    class_group_id: str | None
    observed_at: datetime
    focus: str
    ratings: list[ObservationRatingOut] = Field(max_length=20)
    comments: str | None
    status: Literal["draft", "shared", "acknowledged"]
    shared_at: datetime | None
    acknowledged_at: datetime | None

    @model_validator(mode="after")
    def unique_criteria(self) -> Self:
        if len({rating.criterion for rating in self.ratings}) != len(self.ratings):
            raise ValueError("Observation ratings must have unique criteria")
        return self


class AppraisalReviewOut(AppraisalRecordOut):
    appraisal_cycle_id: str
    staff_employment_id: str
    reviewer_staff_profile_id: str
    self_comments: str | None
    manager_comments: str | None
    overall_rating: int | None
    status: Literal["not_started", "self_review", "manager_review", "completed", "signed_off"]
    completed_at: datetime | None
    signed_off_at: datetime | None


class PdCourseOut(AppraisalRecordOut):
    title: str
    provider: str
    mode: Literal["in_person", "online", "blended"]
    hours: int
    starts_on: date | None
    ends_on: date | None


class StaffCertificationOut(AppraisalRecordOut):
    staff_profile_id: str
    name: str
    issuer: str
    issued_on: date
    expires_on: date | None
    pd_course_id: str | None
    certificate_file_id: str | None


class AppraisalAiSuggestionOut(Contract):
    id: str
    tenant_id: str
    kind: Literal["observation_summary", "pd_suggestion"]
    observation_id: str | None
    appraisal_review_id: str | None
    ai_generated: Literal[True]
    text: str | None  # D177: null when the sealed value cannot be read.
    suggested_pd_course_ids: list[str]
    reasons: list[str]
    created_at: datetime
    decision: Literal["pending", "accepted", "edited", "rejected"]
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
