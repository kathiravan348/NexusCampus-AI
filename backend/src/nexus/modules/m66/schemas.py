"""M66 contracts and write input validation."""

from datetime import date, datetime
from typing import Annotated, Any, Literal, Self
from uuid import UUID

from pydantic import BeforeValidator, Field, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import ClientId, RecordId, UtcInstant, WriteInput, _trimmed
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m66.models import TripAiDraft

Status = Literal["planning", "open_for_consent", "confirmed", "running", "completed", "cancelled"]
OccasionKind = Literal["trip", "event", "match", "exam", "camp", "industrial_visit"]
LinkedOccasionKind = Literal["event", "match", "exam"]
LINKED_OCCASIONS = ("event", "match", "exam")
Decision = Literal["given", "refused", "withdrawn"]
Signature = Literal["portal_click", "otp", "paper_scan"]
Payment = Literal["wallet", "online", "waived"]
MarkStatus = Literal["present", "missing", "with_guardian"]
ContentType = Literal["application/pdf", "image/jpeg", "image/png"]
FileId = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$")]
Name = Annotated[str, BeforeValidator(_trimmed(200))]
Short = Annotated[str, BeforeValidator(_trimmed(100))]
Summary = Annotated[str, BeforeValidator(_trimmed(300))]
Currency = Annotated[str, Field(pattern=r"^[A-Z]{3}$")]


class Stop(WriteInput):
    at: UtcInstant
    place: Short
    activity: Name


class Hazard(WriteInput):
    hazard: Name
    likelihood: Annotated[int, Field(ge=1, le=5)]
    severity: Annotated[int, Field(ge=1, le=5)]
    controls: Annotated[str, BeforeValidator(_trimmed(500))]


class Mark(WriteInput):
    learner_id: RecordId
    status: MarkStatus


Hazards = Annotated[list[Hazard], Field(min_length=1, max_length=40)]


class TripOut(Contract):
    id: str
    tenant_id: str
    campus_id: str
    title: str
    leader_staff_profile_id: str
    current_version: int
    status: str
    occasion_kind: OccasionKind = "trip"
    source_ref_id: str | None = None
    created_at: datetime
    updated_at: datetime
    staff_staff_profile_ids: list[str]
    learner_ids: list[str]
    consent_learner_ids: list[str] = Field(default_factory=list)


class TripVersionOut(Contract):
    id: str
    tenant_id: str
    trip_id: str
    version: int
    departs_at: datetime
    returns_at: datetime
    destination: str
    itinerary: list[Stop]
    overnight: bool
    cost_per_learner: int
    currency: str
    change_summary: str | None
    created_at: datetime


class TripAiDraftOut(Contract):
    id: str
    tenant_id: str
    trip_version_id: str
    hazards: list[Hazard]
    reasons: list[str]
    decision: str
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime
    ai_generated: Literal[True]

    @classmethod
    def model_validate(cls, obj: Any, **kwargs: Any) -> Self:
        # The AI marker is derived from the stored suggestion, but required on the wire.
        if isinstance(obj, TripAiDraft):
            obj = {
                field.alias or name: True if name == "ai_generated" else getattr(obj, name)
                for name, field in cls.model_fields.items()
            }
        return super().model_validate(obj, **kwargs)


class RiskAssessmentOut(Contract):
    id: str
    tenant_id: str
    trip_version_id: str
    hazards: list[Hazard]
    ai_draft_id: str | None
    approved_by_staff_profile_id: str | None
    approved_at: datetime | None
    created_at: datetime


class TripConsentFileOut(Contract):
    id: str
    tenant_id: str
    trip_id: str
    learner_id: str
    content_type: str
    size_bytes: int
    uploaded_by_staff_profile_id: str
    completed_at: datetime


class TripConsentOut(Contract):
    id: str
    tenant_id: str
    trip_id: str
    trip_version: int
    learner_id: str
    guardian_person_id: str
    decision: str
    medical_note_shared: bool
    at: datetime
    signature_method: str
    paper_file_id: str | None


class TripPaymentOut(Contract):
    id: str
    tenant_id: str
    trip_id: str
    learner_id: str
    amount: int
    currency: str
    method: str
    wallet_entry_id: str | None
    provider_reference: str | None
    waived_by_staff_profile_id: str | None
    at: datetime


class TripRefundOut(Contract):
    id: str
    tenant_id: str
    trip_id: str
    trip_payment_id: str
    learner_id: str
    amount: int
    currency: str
    wallet_entry_id: str
    recorded_by_staff_profile_id: str
    at: datetime


class TripRefundRunOut(Contract):
    trip_id: str
    refunds: list[TripRefundOut]
    other_payment_count: int


class TripAllergyOut(Contract):
    allergen: Annotated[str, BeforeValidator(_trimmed(80))]
    severity: Literal["mild", "moderate", "severe", "anaphylaxis"]
    reaction: Annotated[str | None, BeforeValidator(_trimmed(300))]


class TripMedicationOut(Contract):
    name: Annotated[str, BeforeValidator(_trimmed(120))]
    dose: Annotated[str, BeforeValidator(_trimmed(60))]
    route: Literal["oral", "inhaled", "topical", "injection", "other"]
    schedule: Literal["as_needed", "daily", "with_meals", "other"]
    instructions: Annotated[str, BeforeValidator(_trimmed(500))]


class TripMedicalSummaryOut(Contract):
    trip_id: str
    learner_id: str
    allergies: Annotated[list[TripAllergyOut], Field(max_length=20)]
    medications: Annotated[list[TripMedicationOut], Field(max_length=20)]
    available_from: date
    available_to: date


class TripRollCallOut(Contract):
    id: str
    tenant_id: str
    trip_id: str
    point: str
    taken_at: datetime
    taken_by_staff_profile_id: str
    client_id: UUID
    device_id: str | None
    marks: list[Mark]


class TripIn(WriteInput):
    campus_id: RecordId
    title: Name
    leader_staff_profile_id: RecordId
    staff_staff_profile_ids: Annotated[list[RecordId], Field(max_length=20)]
    learner_ids: Annotated[list[RecordId], Field(min_length=1, max_length=500)]
    occasion_kind: OccasionKind = "trip"
    source_ref_id: RecordId | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if len(set(self.staff_staff_profile_ids)) != len(self.staff_staff_profile_ids) or (
            self.leader_staff_profile_id in self.staff_staff_profile_ids
        ):
            raise invalid_field("staffStaffProfileIds")
        if len(set(self.learner_ids)) != len(self.learner_ids):
            raise invalid_field("learnerIds")
        if (self.occasion_kind in LINKED_OCCASIONS) != (self.source_ref_id is not None):
            raise invalid_field("sourceRefId")
        return self


class VersionIn(WriteInput):
    departs_at: UtcInstant
    returns_at: UtcInstant
    destination: Name
    itinerary: Annotated[list[Stop], Field(min_length=1, max_length=30)]
    cost_per_learner: Annotated[int, Field(ge=0, le=9007199254740991)]
    currency: Currency
    change_summary: Summary | None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if self.returns_at <= self.departs_at:
            raise invalid_field("returnsAt")
        if any(a.at > b.at for a, b in zip(self.itinerary, self.itinerary[1:], strict=False)):
            raise invalid_field("itinerary")
        return self


class CreateIn(WriteInput):
    trip: TripIn
    version: VersionIn


class StatusIn(WriteInput):
    action: Literal["open_consent", "confirm", "start", "complete", "cancel"]


class RiskIn(WriteInput):
    trip_id: RecordId
    hazards: Hazards


class DecideIn(WriteInput):
    decision: Literal["accepted", "edited", "rejected"]
    hazards: Hazards | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if (self.decision == "edited") != (self.hazards is not None) or (
            "hazards" in self.model_fields_set and self.hazards is None
        ):
            raise invalid_field("hazards")
        return self


class ConsentIn(WriteInput):
    trip_version: int | None = Field(default=None, ge=1)
    trip_id: RecordId
    learner_id: RecordId
    guardian_person_id: RecordId | None
    decision: Decision
    medical_note_shared: bool
    signature_method: Signature
    paper_file_id: FileId | None

    @model_validator(mode="after")
    def rules(self) -> Self:
        paper = self.signature_method == "paper_scan"
        if paper != (self.paper_file_id is not None):
            raise invalid_field("paperFileId")
        if paper != (self.guardian_person_id is not None):
            raise invalid_field("guardianPersonId")
        return self


class PaymentIn(WriteInput):
    trip_id: RecordId
    learner_id: RecordId
    method: Payment
    provider_reference: Short | None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if (self.method == "online") != (self.provider_reference is not None):
            raise invalid_field("providerReference")
        return self


class RollIn(WriteInput):
    trip_id: RecordId
    point: Short
    taken_at: UtcInstant
    marks: Annotated[list[Mark], Field(min_length=1, max_length=500)]
    client_id: ClientId
    device_id: RecordId

    @model_validator(mode="after")
    def rules(self) -> Self:
        if len({m.learner_id for m in self.marks}) != len(self.marks):
            raise invalid_field("marks")
        return self


class UploadIn(WriteInput):
    trip_id: RecordId
    learner_id: RecordId
    content_type: ContentType
    size_bytes: Annotated[int, Field(ge=1, le=10485760)]
    sha256: Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
