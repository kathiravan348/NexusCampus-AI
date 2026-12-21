"""M67 contract inputs and outputs."""

import re
from datetime import date, datetime
from typing import Annotated, Any, Literal, Self
from urllib.parse import urlsplit

from pydantic import BeforeValidator, Field, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import Day, RecordId, UtcInstant, WriteInput, _trimmed
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m67.models import JobMatch, ResumeReview

Name = Annotated[str, BeforeValidator(_trimmed(200))]
Role = Annotated[str, BeforeValidator(_trimmed(80))]
Round = Annotated[str, BeforeValidator(_trimmed(40))]
Money = Annotated[int, Field(ge=0, le=9007199254740991)]
Currency = Annotated[str, Field(pattern=r"^[A-Z]{3}$")]
FileId = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$")]
Notes = Annotated[str, BeforeValidator(_trimmed(2000))]
NextStep = Annotated[str, BeforeValidator(_trimmed(300))]
_EMAIL = re.compile(r"^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+.\-]*[A-Za-z0-9_+\-])@([A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$")


def _email(value: object) -> object:
    if not isinstance(value, str) or len(value) > 254 or _EMAIL.fullmatch(value) is None:
        raise ValueError("Invalid email")
    return value


Email = Annotated[str, BeforeValidator(_email)]


def _website(value: object) -> object:
    if value is None:
        return None
    if not isinstance(value, str) or not value.startswith("https://") or "\x00" in value:
        raise ValueError("Invalid website")
    try:
        parsed = urlsplit(value)
        if not parsed.hostname or any(char.isspace() for char in parsed.netloc):
            raise ValueError("Invalid website")
        # Accessing port checks its syntax and range.
        _ = parsed.port
    except ValueError:
        raise ValueError("Invalid website") from None
    return value


Website = Annotated[str, BeforeValidator(_website)]


class Eligibility(WriteInput):
    programme_ids: Annotated[list[RecordId], Field(max_length=50)]
    min_grade_point_bps: Annotated[int, Field(ge=0, le=10000)] | None
    graduation_years: Annotated[list[Annotated[int, Field(ge=2000, le=2100)]], Field(max_length=5)]
    max_active_backlogs: Annotated[int, Field(ge=0, le=20)] | None

    @model_validator(mode="after")
    def unique(self) -> Self:
        paths = []
        if len(set(self.programme_ids)) != len(self.programme_ids):
            paths.append("eligibility.programmeIds")
        if len(set(self.graduation_years)) != len(self.graduation_years):
            paths.append("eligibility.graduationYears")
        if paths:
            raise invalid_field(*paths)
        return self


class RecruiterIn(WriteInput):
    name: Name
    sector: Annotated[str, BeforeValidator(_trimmed(60))]
    website: Website | None
    contact_name: Name
    contact_email: Email


class DriveIn(WriteInput):
    recruiter_id: RecordId
    title: Name
    roles: Annotated[list[Role], Field(min_length=1, max_length=10)]
    mode: Literal["on_campus", "virtual", "off_campus"]
    opens_at: UtcInstant
    closes_at: UtcInstant
    eligibility: Eligibility
    rounds: Annotated[list[Round], Field(min_length=1, max_length=8)]
    ctc_min: Money | None
    ctc_max: Money | None
    currency: Currency | None

    @model_validator(mode="after")
    def rules(self) -> Self:
        paths = []
        if self.closes_at <= self.opens_at:
            paths.append("closesAt")
        if len(set(self.rounds)) != len(self.rounds):
            paths.append("rounds")
        if self.ctc_min is not None and self.ctc_max is not None and self.ctc_min > self.ctc_max:
            paths.append("ctcMax")
        if (self.currency is not None) != (self.ctc_min is not None or self.ctc_max is not None):
            paths.append("currency")
        if paths:
            raise invalid_field(*paths)
        return self


class ApplicationIn(WriteInput):
    drive_id: RecordId
    resume_file_id: FileId


class ResultIn(WriteInput):
    outcome: Literal["shortlist", "advance", "selected", "not_selected"]


class OfferIn(WriteInput):
    application_id: RecordId
    role: Role
    ctc_annual: Money
    currency: Currency
    joining_on: Day | None
    offer_letter_file_id: FileId | None


class ResponseIn(WriteInput):
    response: Literal["accepted", "declined"]


class GuidanceIn(WriteInput):
    learner_id: RecordId
    at: UtcInstant
    topic: Annotated[str, BeforeValidator(_trimmed(120))]
    notes: Notes | None
    next_step: NextStep | None


class ReviewIn(WriteInput):
    application_id: RecordId | None


class DecideIn(WriteInput):
    decision: Literal["shown", "dismissed"]


class UploadIn(WriteInput):
    kind: Literal["resume", "offer_letter"]
    application_id: RecordId | None
    content_type: Literal["application/pdf"]
    size_bytes: Annotated[int, Field(ge=1, le=5242880)]
    sha256: Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]

    @model_validator(mode="after")
    def application(self) -> Self:
        if (self.kind == "offer_letter") != (self.application_id is not None):
            raise invalid_field("applicationId")
        return self


class PatchInput(WriteInput):
    @model_validator(mode="after")
    def nonempty(self) -> Self:
        if not self.model_fields_set:
            raise invalid_field("body")
        return self


class RecruiterPatch(PatchInput):
    name: Name = None  # type: ignore[assignment]
    sector: Annotated[str, BeforeValidator(_trimmed(60))] = None  # type: ignore[assignment]
    website: Website | None = None
    contact_name: Name = None  # type: ignore[assignment]
    contact_email: Email = None  # type: ignore[assignment]
    status: Literal["active", "blocked"] = None  # type: ignore[assignment]


class DrivePatch(PatchInput):
    title: Name = None  # type: ignore[assignment]
    roles: Annotated[list[Role], Field(min_length=1, max_length=10)] = None  # type: ignore[assignment]
    mode: Literal["on_campus", "virtual", "off_campus"] = None  # type: ignore[assignment]
    opens_at: UtcInstant = None  # type: ignore[assignment]
    closes_at: UtcInstant = None  # type: ignore[assignment]
    eligibility: Eligibility = None  # type: ignore[assignment]
    rounds: Annotated[list[Round], Field(min_length=1, max_length=8)] = None  # type: ignore[assignment]
    ctc_min: Money | None = None
    ctc_max: Money | None = None
    currency: Currency | None = None
    status: Literal["draft", "open", "closed", "completed"] = None  # type: ignore[assignment]


class GuidancePatch(PatchInput):
    notes: Notes | None = None
    next_step: NextStep | None = None


class RecruiterOut(Contract):
    id: str
    tenant_id: str
    name: str
    sector: str
    website: str | None
    contact_name: str
    contact_email: str
    status: str
    created_at: datetime


class DriveOut(Contract):
    id: str
    tenant_id: str
    recruiter_id: str
    title: str
    roles: list[str]
    mode: str
    opens_at: datetime
    closes_at: datetime
    rounds: list[str]
    ctc_min: int | None
    ctc_max: int | None
    currency: str | None
    status: str
    created_at: datetime
    updated_at: datetime
    eligibility: Eligibility


class PlacementFileOut(Contract):
    id: str
    tenant_id: str
    kind: str
    learner_id: str
    application_id: str | None
    content_type: str
    size_bytes: int
    completed_at: datetime
    uploaded_by_profile_id: str


class ApplicationOut(Contract):
    id: str
    tenant_id: str
    drive_id: str
    learner_id: str
    resume_file_id: str
    current_round: int
    status: str
    decided_by_staff_profile_id: str | None
    created_at: datetime
    updated_at: datetime


class OfferOut(Contract):
    id: str
    tenant_id: str
    application_id: str
    role: str
    ctc_annual: int
    currency: str
    joining_on: date | None
    offer_letter_file_id: str | None
    status: str
    responded_at: datetime | None
    created_at: datetime


class GuidanceOut(Contract):
    id: str
    tenant_id: str
    learner_id: str
    counsellor_staff_profile_id: str
    at: datetime
    topic: str | None
    notes: str | None
    next_step: str | None


class ResumeSuggestion(Contract):
    section: Annotated[str, BeforeValidator(_trimmed(40))]
    suggestion: NextStep


class ResumeReviewOut(Contract):
    id: str
    tenant_id: str
    learner_id: str
    application_id: str | None
    suggestions: Annotated[list[ResumeSuggestion], Field(min_length=1, max_length=10)]
    reasons: Annotated[list[NextStep], Field(min_length=1, max_length=5)] | None
    created_at: datetime
    ai_generated: Literal[True]

    @classmethod
    def model_validate(cls, obj: Any, **kwargs: Any) -> Self:
        # The AI marker is derived from the stored suggestion, but required on the wire.
        if isinstance(obj, ResumeReview):
            obj = {
                field.alias or name: True if name == "ai_generated" else getattr(obj, name)
                for name, field in cls.model_fields.items()
            }
        return super().model_validate(obj, **kwargs)


class JobMatchOut(Contract):
    id: str
    tenant_id: str
    learner_id: str
    drive_id: str
    band: str
    reasons: list[str] | None
    decision: str
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime
    ai_generated: Literal[True]

    @classmethod
    def model_validate(cls, obj: Any, **kwargs: Any) -> Self:
        # The AI marker is derived from the stored suggestion, but required on the wire.
        if isinstance(obj, JobMatch):
            obj = {
                field.alias or name: True if name == "ai_generated" else getattr(obj, name)
                for name, field in cls.model_fields.items()
            }
        return super().model_validate(obj, **kwargs)
