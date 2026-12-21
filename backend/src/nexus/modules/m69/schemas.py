"""M69 contract validation and responses."""

from datetime import date, datetime
from typing import Annotated, Any, Literal, Self

from pydantic import AfterValidator, BeforeValidator, Field, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m14.schemas import country_code
from nexus.modules.m60.write_router import Day, RecordId, WriteInput, _trimmed
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m67.schemas import FileId, Name, PatchInput
from nexus.modules.m69.models import Checklist

Country = Annotated[str, AfterValidator(country_code)]
LastFour = Annotated[str, Field(pattern=r"^[A-Za-z0-9]{4}$")]
Note = Annotated[str, BeforeValidator(_trimmed(300))]
Sponsor = Literal["self", "family", "scholarship", "employer", "government"]
VisaStatus = Literal["planned", "applied", "granted", "refused", "expired"]
Direction = Literal["inbound", "outbound", "both"]
AgreementStatus = Literal["draft", "active", "expired"]
EnrolmentStatus = Literal["nominated", "accepted", "in_progress", "completed", "withdrawn"]
Credits = Annotated[float, Field(ge=0, le=60, multiple_of=0.5)]
PassportIds = Annotated[list[FileId], Field(max_length=3)]
VisaIds = Annotated[list[FileId], Field(max_length=5)]
EvidenceIds = Annotated[list[FileId], Field(min_length=1, max_length=5)]


class ProfileIn(WriteInput):
    learner_id: RecordId
    nationality: Country
    second_nationality: Country | None
    passport_last4: LastFour
    passport_expires_on: Day
    sponsor: Sponsor
    arrival_on: Day | None

    @model_validator(mode="after")
    def distinct(self) -> Self:
        if self.nationality == self.second_nationality:
            raise invalid_field("secondNationality")
        return self


class ProfilePatch(PatchInput):
    nationality: Country = None  # type: ignore[assignment]
    second_nationality: Country | None = None
    passport_last4: LastFour = None  # type: ignore[assignment]
    passport_expires_on: Day = None  # type: ignore[assignment]
    passport_file_ids: PassportIds = None  # type: ignore[assignment]
    sponsor: Sponsor = None  # type: ignore[assignment]
    arrival_on: Day | None = None


class VisaIn(WriteInput):
    learner_id: RecordId
    country: Country
    kind: Literal["student", "exchange", "dependant", "work", "other"]
    reference_last4: LastFour | None
    status: VisaStatus
    issued_on: Day | None
    expires_on: Day | None
    conditions: Note | None

    @model_validator(mode="after")
    def dates(self) -> Self:
        issued = self.status in ("granted", "expired")
        if issued != (self.issued_on is not None) or issued != (self.expires_on is not None):
            raise invalid_field("issuedOn")
        if self.issued_on is not None and self.expires_on is not None and self.expires_on <= self.issued_on:
            raise invalid_field("expiresOn")
        return self


class VisaPatch(PatchInput):
    reference_last4: LastFour | None = None
    status: VisaStatus = None  # type: ignore[assignment]
    issued_on: Day | None = None
    expires_on: Day | None = None
    conditions: Note | None = None
    file_ids: VisaIds = None  # type: ignore[assignment]


class AgreementIn(WriteInput):
    partner_name: Name
    partner_country: Country
    direction: Direction
    starts_on: Day
    ends_on: Day
    seats_per_year: Annotated[int, Field(ge=1, le=500)]
    credit_system: Literal["ects", "us_credit", "cbcs", "other"]

    @model_validator(mode="after")
    def dates(self) -> Self:
        if self.ends_on <= self.starts_on:
            raise invalid_field("endsOn")
        return self


class AgreementPatch(PatchInput):
    status: AgreementStatus = None  # type: ignore[assignment]
    ends_on: Day = None  # type: ignore[assignment]
    seats_per_year: Annotated[int, Field(ge=1, le=500)] = None  # type: ignore[assignment]


class EnrolmentIn(WriteInput):
    agreement_id: RecordId
    learner_id: RecordId
    direction: Literal["inbound", "outbound"]
    term: Annotated[str, BeforeValidator(_trimmed(40))]


class StatusIn(WriteInput):
    status: EnrolmentStatus


class TransferIn(WriteInput):
    learner_id: RecordId
    exchange_enrolment_id: RecordId | None
    external_institution: Name
    external_course: Annotated[str, BeforeValidator(_trimmed(120))]
    external_credits: Credits
    mapped_course_id: RecordId | None
    evidence_file_ids: EvidenceIds

    @model_validator(mode="after")
    def unique(self) -> Self:
        if len(set(self.evidence_file_ids)) != len(self.evidence_file_ids):
            raise invalid_field("evidenceFileIds")
        return self


class DecideTransfer(WriteInput):
    decision: Literal["approved", "rejected"]
    granted_credits: Credits | None = None
    mapped_course_id: RecordId | None
    reason: Note | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if (self.decision == "approved") != (self.granted_credits is not None):
            raise invalid_field("grantedCredits")
        if self.decision == "rejected" and self.reason is None:
            raise invalid_field("reason")
        return self


class DecideChecklist(WriteInput):
    decision: Literal["accepted", "dismissed"]


class UploadIn(WriteInput):
    purpose: Literal["passport", "visa", "transfer_evidence"]
    learner_id: RecordId
    content_type: Literal["application/pdf", "image/jpeg", "image/png"]
    size_bytes: Annotated[int, Field(ge=1, le=10485760)]
    sha256: Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]


class RowOut(Contract):
    id: str
    tenant_id: str
    created_at: datetime


class ProfileOut(RowOut):
    learner_id: str
    nationality: str
    second_nationality: str | None
    passport_last4: str
    passport_expires_on: date
    passport_file_ids: list[str]
    sponsor: str
    arrival_on: date | None
    updated_at: datetime


class VisaOut(RowOut):
    learner_id: str
    country: str
    kind: str
    reference_last4: str | None
    status: str
    issued_on: date | None
    expires_on: date | None
    conditions: str | None
    file_ids: list[str]
    updated_at: datetime


class AgreementOut(RowOut):
    partner_name: str
    partner_country: str
    direction: str
    starts_on: date
    ends_on: date
    seats_per_year: int
    credit_system: str
    status: str


class EnrolmentOut(RowOut):
    agreement_id: str
    learner_id: str
    direction: str
    term: str
    status: str
    updated_at: datetime


class TransferOut(RowOut):
    learner_id: str
    exchange_enrolment_id: str | None
    external_institution: str
    external_course: str
    external_credits: float
    mapped_course_id: str | None
    granted_credits: float | None
    status: str
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    reason: str | None
    evidence_file_ids: list[str]


class ChecklistItem(Contract):
    document: Annotated[str, BeforeValidator(_trimmed(80))]
    why: Note


class ChecklistOut(RowOut):
    learner_id: str
    destination_country: str
    items: Annotated[list[ChecklistItem], Field(min_length=1, max_length=20)]
    reasons: Annotated[list[Note], Field(min_length=1, max_length=5)] | None
    decision: str
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    ai_generated: Literal[True]

    @classmethod
    def model_validate(cls, obj: Any, **kwargs: Any) -> Self:
        # The AI marker is derived from the stored suggestion, but required on the wire.
        if isinstance(obj, Checklist):
            obj = {
                field.alias or name: True if name == "ai_generated" else getattr(obj, name)
                for name, field in cls.model_fields.items()
            }
        return super().model_validate(obj, **kwargs)

    @model_validator(mode="after")
    def unique(self) -> Self:
        if len({item.document for item in self.items}) != len(self.items):
            raise ValueError("Duplicate checklist document")
        return self


class FileOut(Contract):
    id: str
    tenant_id: str
    purpose: str
    learner_id: str
    content_type: str
    size_bytes: int
    completed_at: datetime
    uploaded_by_staff_profile_id: str
