"""M68 contract inputs and outputs."""

from datetime import date, datetime
from typing import Annotated, Any, Literal, Self
from uuid import UUID

from pydantic import BeforeValidator, Field, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import ClientId, Day, RecordId, WriteInput, _trimmed
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m67.schemas import Currency, Email, Money, Name, Notes, PatchInput, Role
from nexus.modules.m68.models import LogbookSummary

Kind = Literal["internship", "apprenticeship", "industrial_training"]
Status = Literal["planned", "active", "completed", "terminated"]
Credits = Annotated[float, Field(ge=0, le=60, multiple_of=0.5)]
Hours = Annotated[float, Field(ge=0, le=80, multiple_of=0.25)]
Reason = Annotated[str, BeforeValidator(_trimmed(300))]
Comment = Annotated[str, BeforeValidator(_trimmed(500))]
Stage = Literal["mid", "final"]


class InternshipIn(WriteInput):
    learner_id: RecordId
    kind: Kind
    host_name: Name
    recruiter_id: RecordId | None
    role: Role
    supervisor_name: Name
    supervisor_email: Email
    mentor_staff_profile_id: RecordId
    starts_on: Day
    ends_on: Day
    required_hours: Annotated[int, Field(ge=1, le=4000)]
    credits: Credits | None
    stipend_monthly: Money | None
    currency: Currency | None

    @model_validator(mode="after")
    def rules(self) -> Self:
        paths = []
        if self.ends_on < self.starts_on:
            paths.append("endsOn")
        if (self.stipend_monthly is None) != (self.currency is None):
            paths.append("currency")
        if paths:
            raise invalid_field(*paths)
        return self


class InternshipPatch(PatchInput):
    kind: Kind = None  # type: ignore[assignment]
    host_name: Name = None  # type: ignore[assignment]
    recruiter_id: RecordId | None = None
    role: Role = None  # type: ignore[assignment]
    supervisor_name: Name = None  # type: ignore[assignment]
    supervisor_email: Email = None  # type: ignore[assignment]
    mentor_staff_profile_id: RecordId = None  # type: ignore[assignment]
    starts_on: Day = None  # type: ignore[assignment]
    ends_on: Day = None  # type: ignore[assignment]
    required_hours: Annotated[int, Field(ge=1, le=4000)] = None  # type: ignore[assignment]
    credits: Credits | None = None
    stipend_monthly: Money | None = None
    currency: Currency | None = None
    status: Status = None  # type: ignore[assignment]
    terminated_reason: Reason | None = None

    @model_validator(mode="after")
    def termination(self) -> Self:
        if self.status == "terminated" and self.terminated_reason is None:
            raise invalid_field("terminatedReason")
        return self


class WeekIn(WriteInput):
    internship_id: RecordId
    week_starting: Day
    tasks: Notes
    learning: Notes
    hours: Hours
    client_id: ClientId
    device_id: RecordId
    submit: bool


class ReturnIn(WriteInput):
    supervisor_comment: Comment


class Rating(WriteInput):
    criterion: Annotated[str, BeforeValidator(_trimmed(60))]
    score: Annotated[int, Field(ge=1, le=5)]


class ReviewIn(WriteInput):
    stage: Stage
    ratings: Annotated[list[Rating], Field(min_length=1, max_length=8)]
    comments: Notes | None
    recommend_hire: bool | None

    @model_validator(mode="after")
    def unique(self) -> Self:
        if len({rating.criterion for rating in self.ratings}) != len(self.ratings):
            raise invalid_field("ratings")
        return self


class DecideIn(WriteInput):
    decision: Literal["accepted", "edited", "rejected"]
    summary: Notes = None  # type: ignore[assignment]

    @model_validator(mode="after")
    def edited(self) -> Self:
        if (self.decision == "edited") != ("summary" in self.model_fields_set):
            raise invalid_field("summary")
        return self


class InternshipHoursOut(Contract):
    internship_id: str
    required_hours: int
    approved_hours: float
    submitted_hours: float


class InternshipOut(Contract):
    id: str
    tenant_id: str
    learner_id: str
    kind: str
    host_name: str
    recruiter_id: str | None
    role: str
    supervisor_name: str
    supervisor_email: str
    mentor_staff_profile_id: str
    starts_on: date
    ends_on: date
    required_hours: int
    credits: float | None
    stipend_monthly: int | None
    currency: str | None
    status: str
    terminated_reason: str | None
    created_at: datetime
    updated_at: datetime


class LogbookEntryOut(Contract):
    id: str
    tenant_id: str
    internship_id: str
    week_starting: date
    tasks: str | None
    learning: str | None
    hours: float
    status: str
    supervisor_comment: str | None
    approved_at: datetime | None
    client_id: UUID
    device_id: str | None
    created_at: datetime
    updated_at: datetime


class EmployerReviewOut(Contract):
    id: str
    tenant_id: str
    internship_id: str
    stage: str
    ratings: list[dict[str, object]]
    comments: str | None
    recommend_hire: bool | None
    submitted_via: str
    submitted_at: datetime


class LogbookSummaryOut(Contract):
    id: str
    tenant_id: str
    internship_id: str
    from_week: date
    to_week: date
    summary: str | None
    reasons: list[str] | None
    decision: str
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime
    ai_generated: Literal[True]

    @classmethod
    def model_validate(cls, obj: Any, **kwargs: Any) -> Self:
        # The AI marker is derived from the stored suggestion, but required on the wire.
        if isinstance(obj, LogbookSummary):
            obj = {
                field.alias or name: True if name == "ai_generated" else getattr(obj, name)
                for name, field in cls.model_fields.items()
            }
        return super().model_validate(obj, **kwargs)
