"""M61 health contracts and strict write validation."""

from datetime import date, datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import BeforeValidator, Field, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m85.write_router import ClientId, RecordId, UtcInstant, WriteInput, _trimmed


def _file_id(value: object) -> str:
    import re

    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}", value):
        raise ValueError("Invalid file ID")
    return value


type FileId = Annotated[str, BeforeValidator(_file_id)]


def _date(value: object) -> date:
    if not isinstance(value, str) or len(value) != 10:
        raise ValueError("Invalid date")
    parsed = date.fromisoformat(value)
    if parsed.isoformat() != value:
        raise ValueError("Invalid date")
    return parsed


type CalendarDate = Annotated[date, BeforeValidator(_date)]


class HealthFileOut(Contract):
    id: str
    tenant_id: str
    purpose: Literal["allergy_plan", "immunisation_evidence", "medication_consent"]
    learner_id: str
    content_type: Literal["application/pdf", "image/jpeg", "image/png"]
    size_bytes: int
    uploaded_by_staff_profile_id: str
    completed_at: datetime


class ClinicVisitOut(Contract):
    id: str
    tenant_id: str
    campus_id: str
    patient_kind: Literal["learner", "staff"]
    patient_ref_id: str
    arrived_at: datetime
    left_at: datetime | None
    complaint: Annotated[str, BeforeValidator(_trimmed(300))]
    assessment: Annotated[str | None, BeforeValidator(_trimmed(2000))]
    outcome: Literal["returned_to_class", "rested", "sent_home", "referred", "hospital"] | None
    guardian_notified_at: datetime | None
    seen_by_staff_profile_id: str
    client_id: UUID
    device_id: str | None
    created_at: datetime
    updated_at: datetime


class MedicationOrderOut(Contract):
    id: str
    tenant_id: str
    learner_id: str
    name: Annotated[str, BeforeValidator(_trimmed(120))]
    dose: Annotated[str, BeforeValidator(_trimmed(60))]
    route: Literal["oral", "inhaled", "topical", "injection", "other"]
    schedule: Literal["as_needed", "daily", "with_meals", "other"]
    instructions: Annotated[str, BeforeValidator(_trimmed(500))]
    starts_on: date
    ends_on: date | None
    consent_file_id: str | None
    stored_at: Annotated[str, BeforeValidator(_trimmed(60))]
    created_by_staff_profile_id: str
    created_at: datetime
    updated_at: datetime


class MedicationAdministrationOut(Contract):
    id: str
    tenant_id: str
    order_id: str
    given_at: datetime
    outcome: Literal["given", "refused", "missed", "not_available"]
    note: Annotated[str | None, BeforeValidator(_trimmed(300))]
    given_by_staff_profile_id: str
    client_id: UUID
    device_id: str | None


class ImmunisationOut(Contract):
    id: str
    tenant_id: str
    learner_id: str
    vaccine: Annotated[str, BeforeValidator(_trimmed(80))]
    dose_number: int
    given_on: date
    source: Literal["clinic", "guardian_record", "outside_provider"]
    evidence_file_id: str | None
    recorded_by_staff_profile_id: str
    created_at: datetime


class AllergyOut(Contract):
    id: str
    tenant_id: str
    learner_id: str
    allergen: Annotated[str, BeforeValidator(_trimmed(80))]
    allergen_tags: Annotated[
        list[
            Literal[
                "gluten",
                "crustaceans",
                "eggs",
                "fish",
                "peanuts",
                "soy",
                "milk",
                "tree_nuts",
                "celery",
                "mustard",
                "sesame",
                "sulphites",
                "lupin",
                "molluscs",
            ]
        ],
        Field(max_length=14),
    ]
    severity: Literal["mild", "moderate", "severe", "anaphylaxis"]
    reaction: Annotated[str | None, BeforeValidator(_trimmed(300))]
    emergency_plan_file_id: str | None
    verified_by_staff_profile_id: str | None
    created_at: datetime
    updated_at: datetime


class HealthIncidentOut(Contract):
    id: str
    tenant_id: str
    campus_id: str
    learner_id: str
    occurred_at: datetime
    place: Annotated[str, BeforeValidator(_trimmed(100))]
    description: Annotated[str, BeforeValidator(_trimmed(2000))]
    injury: Literal["none", "minor", "needs_treatment", "serious"]
    emergency_event_id: str | None
    clinic_visit_id: str | None
    guardian_notified_at: datetime | None
    reported_by_staff_profile_id: str
    created_at: datetime


class HealthFileUploadIn(WriteInput):
    purpose: Literal["allergy_plan", "immunisation_evidence", "medication_consent"]
    learner_id: RecordId
    content_type: Literal["application/pdf", "image/jpeg", "image/png"]
    size_bytes: Annotated[int, Field(ge=1, le=10485760)]
    sha256: Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]


class VisitOpenIn(WriteInput):
    campus_id: RecordId
    patient_kind: Literal["learner", "staff"]
    patient_ref_id: RecordId
    arrived_at: UtcInstant
    complaint: Annotated[str, BeforeValidator(_trimmed(300))]
    client_id: ClientId
    device_id: RecordId | None


class VisitCloseIn(WriteInput):
    left_at: UtcInstant
    assessment: Annotated[str | None, BeforeValidator(_trimmed(2000))]
    outcome: Literal["returned_to_class", "rested", "sent_home", "referred", "hospital"]
    guardian_notified_at: UtcInstant | None


class MedicationOrderIn(WriteInput):
    learner_id: RecordId
    name: Annotated[str, BeforeValidator(_trimmed(120))]
    dose: Annotated[str, BeforeValidator(_trimmed(60))]
    route: Literal["oral", "inhaled", "topical", "injection", "other"]
    schedule: Literal["as_needed", "daily", "with_meals", "other"]
    instructions: Annotated[str, BeforeValidator(_trimmed(500))]
    starts_on: CalendarDate
    ends_on: CalendarDate | None
    consent_file_id: FileId
    stored_at: Annotated[str, BeforeValidator(_trimmed(60))]

    @model_validator(mode="after")
    def check_dates(self) -> Self:
        if self.ends_on is not None and self.ends_on < self.starts_on:
            raise invalid_field("endsOn")
        return self


class MedicationOrderEndIn(WriteInput):
    ends_on: CalendarDate


class DoseIn(WriteInput):
    order_id: RecordId
    given_at: UtcInstant
    outcome: Literal["given", "refused", "missed", "not_available"]
    note: Annotated[str | None, BeforeValidator(_trimmed(300))]
    client_id: ClientId
    device_id: RecordId | None


class AllergyUpdateIn(WriteInput):
    allergen: Annotated[str, BeforeValidator(_trimmed(80))]
    allergen_tags: Annotated[
        list[
            Literal[
                "gluten",
                "crustaceans",
                "eggs",
                "fish",
                "peanuts",
                "soy",
                "milk",
                "tree_nuts",
                "celery",
                "mustard",
                "sesame",
                "sulphites",
                "lupin",
                "molluscs",
            ]
        ],
        Field(max_length=14),
    ]
    severity: Literal["mild", "moderate", "severe", "anaphylaxis"]
    reaction: Annotated[str | None, BeforeValidator(_trimmed(300))]
    emergency_plan_file_id: FileId | None

    @model_validator(mode="after")
    def check_allergy(self) -> Self:
        if len(set(self.allergen_tags)) != len(self.allergen_tags):
            raise invalid_field("allergenTags")
        if self.severity == "anaphylaxis" and self.emergency_plan_file_id is None:
            raise invalid_field("emergencyPlanFileId")
        return self


class ImmunisationIn(WriteInput):
    learner_id: RecordId
    vaccine: Annotated[str, BeforeValidator(_trimmed(80))]
    dose_number: Annotated[int, Field(ge=1, le=10)]
    given_on: CalendarDate
    source: Literal["clinic", "guardian_record", "outside_provider"]
    evidence_file_id: FileId | None


class IncidentIn(WriteInput):
    campus_id: RecordId
    learner_id: RecordId
    occurred_at: UtcInstant
    place: Annotated[str, BeforeValidator(_trimmed(100))]
    description: Annotated[str, BeforeValidator(_trimmed(2000))]
    injury: Literal["none", "minor", "needs_treatment", "serious"]
    emergency_event_id: RecordId | None
    clinic_visit_id: RecordId | None
    guardian_notified_at: UtcInstant | None

    @model_validator(mode="after")
    def check_notice(self) -> Self:
        if self.injury != "none" and self.guardian_notified_at is None:
            raise invalid_field("guardianNotifiedAt")
        return self


class AllergyIn(AllergyUpdateIn):
    learner_id: RecordId


class UploadForm(Contract):
    url: str
    fields: dict[str, str]
    expires_at: datetime


class UploadOut(Contract):
    file_id: str
    upload: UploadForm


class FetchOut(Contract):
    url: str
    expires_at: datetime
