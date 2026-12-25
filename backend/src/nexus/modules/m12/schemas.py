"""Frozen staff admissions wire shapes."""

import re
from datetime import date, datetime
from typing import Annotated, Literal, Self

from pydantic import (
    ConfigDict,
    Field,
    StrictBool,
    StringConstraints,
    ValidationError,
    field_validator,
    model_validator,
)
from pydantic_core import PydanticCustomError

from nexus.core.schemas import Contract
from nexus.modules.m13.schemas import CustomFields
from nexus.modules.m15.schemas import Code, Id, Name, Record, Timestamps

Source = Literal["walk_in", "phone", "website", "public_form", "referral", "campaign", "event", "other"]
EnquiryStatus = Literal["new", "contacted", "visit_booked", "applied", "lost"]
Phone = Annotated[str, StringConstraints(pattern=r"^\+[1-9][0-9]{6,14}(?![\s\S])")]
# Use an absolute end assertion in both Python and the published JSON Schema.
EMAIL_PATTERN = (
    r"^(?!\.)(?!.*\.\.)[A-Za-z0-9_'+.\-]*[A-Za-z0-9_+\-]@"
    r"([A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}(?![\s\S])"
)
Email = Annotated[str, StringConstraints(pattern=EMAIL_PATTERN, max_length=254)]


class EnquiryFields(Contract):
    model_config = ConfigDict(regex_engine="python-re", hide_input_in_errors=True)

    source: Source
    campus_id: Id | None
    contact_name: Name
    contact_phone: Phone | None
    contact_email: Email | None
    learner_name: Name
    program_id: Id | None
    follow_up_on: date | None

    @field_validator("contact_name", "learner_name")
    @classmethod
    def name_length(cls, value: str) -> str:
        # The frozen string limit counts UTF-16 code units, including surrogate pairs.
        if len(value.encode("utf-16-le")) > 400:
            raise ValueError("Invalid enquiry field")
        return value

    @model_validator(mode="after")
    def contact_required(self) -> Self:
        if self.contact_phone is None and self.contact_email is None:
            raise ValidationError.from_exception_data(
                type(self).__name__,
                [
                    {
                        "type": PydanticCustomError("missing_contact", "Invalid enquiry field"),
                        "loc": ("contactPhone",),
                        "input": None,
                    }
                ],
            )
        return self


class ApplyIn(Contract):
    enquiry_id: Id
    program_id: Id
    academic_year_id: Id
    form_id: Id | None = None
    form_name: Name | None = None
    date_of_birth: date
    application_number: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]


class PlacementIn(Contract):
    action: Literal["enrol", "cancel"]
    offer_id: Id
    class_group_id: Id
    expected_status: Literal["accepted", "enrolled"]
    confirmed: StrictBool
    learner_number: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)] | None = None
    effective_from: date | None = None

    @model_validator(mode="after")
    def complete(self) -> Self:
        enrol = self.action == "enrol"
        if (
            not self.confirmed
            or (self.learner_number is not None) != enrol
            or (self.effective_from is not None) != enrol
        ):
            raise ValueError("Confirm the placement details")
        return self


class DecisionIn(Contract):
    action: Literal["waitlist", "offer", "accept", "decline", "expire"]
    class_group_id: Id | None = None
    expires_on: date | None = None
    offer_id: Id | None = None

    @model_validator(mode="after")
    def consistent(self) -> Self:
        offer = self.action == "offer"
        if (
            (self.class_group_id is not None) != offer
            or (self.expires_on is not None) != offer
            or (self.offer_id is not None) != (self.action in {"accept", "decline", "expire"})
        ):
            raise ValueError("Invalid decision fields")
        return self


class EnquiryIn(EnquiryFields):
    model_config = ConfigDict(validate_by_alias=True, validate_by_name=False)

    @field_validator("campus_id", "program_id", "contact_name", "learner_name")
    @classmethod
    def database_text(cls, value: str | None) -> str | None:
        if value is not None and "\x00" in value:
            raise ValueError("Invalid enquiry field")
        return value

    @field_validator("follow_up_on", mode="before")
    @classmethod
    def calendar_date(cls, value: object) -> object:
        if value is not None and (not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value)):
            raise ValueError("Expected a calendar date")
        return value


class EnquiryOut(EnquiryFields, Record, Timestamps):
    institution_id: Id
    campaign_code: Code | None
    status: EnquiryStatus
    lost_reason: Annotated[str, Field(min_length=1, max_length=300)] | None
    assigned_staff_profile_id: Id | None


class ApplicationOut(Record, Timestamps):
    institution_id: Id
    enquiry_id: Id | None
    application_number: Annotated[str, Field(min_length=1, max_length=40)]
    form_id: Id
    academic_year_id: Id
    program_id: Id
    year_level_id: Id | None
    applicant_person_id: Id
    guardian_person_ids: Annotated[list[Id], Field(max_length=4)]
    answers: CustomFields
    document_ids: Annotated[list[Id], Field(max_length=30)]
    status: Literal[
        "draft",
        "submitted",
        "under_review",
        "test_scheduled",
        "offered",
        "waitlisted",
        "accepted",
        "rejected",
        "withdrawn",
        "enrolled",
    ]
    submitted_at: datetime | None
    decided_at: datetime | None


class AdmissionOfferOut(Record):
    application_id: Id
    class_group_id: Id | None
    expires_on: date
    status: Literal["open", "accepted", "declined", "expired", "revoked"]
    responded_at: datetime | None
    created_at: datetime


class WaitlistEntryOut(Record):
    application_id: Id
    program_id: Id
    position: Annotated[int, Field(ge=1)]
    added_at: datetime


class PublicEnquiryIn(Contract):
    """Frozen `PublicEnquiryInput` (D79): consent required, honeypot empty, a contact method present."""

    model_config = ConfigDict(
        regex_engine="python-re", hide_input_in_errors=True, validate_by_alias=True, validate_by_name=False
    )

    learner_name: Name
    contact_name: Name
    contact_phone: Phone | None
    contact_email: Email | None
    program_id: Id | None
    campus_id: Id | None
    consent: StrictBool
    website: Literal[""]

    @field_validator("contact_name", "learner_name", "program_id", "campus_id")
    @classmethod
    def database_text(cls, value: str | None) -> str | None:
        if value is not None and ("\x00" in value or len(value.encode("utf-16-le")) > 400):
            raise ValueError("Invalid enquiry field")
        return value

    @field_validator("consent")
    @classmethod
    def consent_given(cls, value: bool) -> bool:
        if value is not True:
            raise ValueError("Invalid enquiry field")
        return value

    @model_validator(mode="after")
    def contact_required(self) -> Self:
        if self.contact_phone is None and self.contact_email is None:
            raise ValidationError.from_exception_data(
                type(self).__name__,
                [
                    {
                        "type": PydanticCustomError("missing_contact", "Invalid enquiry field"),
                        "loc": ("contactPhone",),
                        "input": None,
                    }
                ],
            )
        return self


class PublicEnquiryOption(Contract):
    id: Id
    name: Name


class PublicEnquiryFormOut(Contract):
    id: Id
    institution_name: Name
    institution_type: Literal["ey", "k12", "he", "voc", "tp", "sk", "onl", "grp"]
    default_locale: str
    supported_locales: Annotated[list[str], Field(min_length=1)]
    programs: list[PublicEnquiryOption]
    campuses: list[PublicEnquiryOption]


class PublicEnquiryReceipt(Contract):
    received: Literal[True] = True


class EnquiryFormSummaryOut(Record):
    institution_id: Id
    institution_name: Name
