"""M70 input and response contracts."""

from datetime import date, datetime
from typing import Annotated, Any, Literal, Self

from pydantic import BeforeValidator, Field, field_validator, model_validator

from nexus.core.schemas import Contract
from nexus.core.validation import check, is_locale
from nexus.modules.m60.write_router import Day, RecordId, UtcInstant, WriteInput, _trimmed
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m67.schemas import Currency, Email, Name, PatchInput
from nexus.modules.m69.schemas import Country
from nexus.modules.m70.models import Draft, Segment

City = Annotated[str, BeforeValidator(_trimmed(80))]
Employer = Annotated[str, BeforeValidator(_trimmed(120))]
Venue = Annotated[str, BeforeValidator(_trimmed(200))]
Purpose = Annotated[str, BeforeValidator(_trimmed(300))]
Subject = Annotated[str, BeforeValidator(_trimmed(120))]
Body = Annotated[str, BeforeValidator(_trimmed(5000))]
Receipt = Annotated[str, BeforeValidator(_trimmed(40))]
Phone = Annotated[str, Field(pattern=r"^\+[1-9][0-9]{6,14}$")]
Year = Annotated[int, Field(ge=1900, le=2100)]
Capacity = Annotated[int, Field(ge=1, le=5000)]
PositiveMoney = Annotated[int, Field(ge=1, le=9007199254740991)]
Money = Annotated[int, Field(ge=0, le=9007199254740991)]
AlumnusStatus = Literal["active", "unsubscribed", "deceased"]
EventStatus = Literal["draft", "published", "cancelled", "completed"]
EventMode = Literal["in_person", "online", "hybrid"]
CampaignStatus = Literal["draft", "live", "closed"]

OfflineMethod = Literal["bank_transfer", "cheque", "cash"]


class AlumnusIn(WriteInput):
    person_id: RecordId | None
    learner_id: RecordId | None
    name: Name
    graduation_year: Year
    programme_id: RecordId | None
    email: Email | None
    phone: Phone | None
    city: City | None
    country: Country | None
    employer: Employer | None


class AlumnusPatch(PatchInput):
    name: Name = None  # type: ignore[assignment]
    graduation_year: Year = None  # type: ignore[assignment]
    programme_id: RecordId | None = None
    email: Email | None = None
    phone: Phone | None = None
    city: City | None = None
    country: Country | None = None
    employer: Employer | None = None


class EventIn(WriteInput):
    title: Name
    mode: EventMode
    starts_at: UtcInstant
    ends_at: UtcInstant
    venue: Venue | None
    capacity: Capacity | None

    @model_validator(mode="after")
    def rules(self) -> Self:
        paths = []
        if self.ends_at <= self.starts_at:
            paths.append("endsAt")
        if self.mode != "online" and self.venue is None:
            paths.append("venue")
        if paths:
            raise invalid_field(*paths)
        return self


class EventPatch(PatchInput):
    title: Name = None  # type: ignore[assignment]
    mode: EventMode = None  # type: ignore[assignment]
    starts_at: UtcInstant = None  # type: ignore[assignment]
    ends_at: UtcInstant = None  # type: ignore[assignment]
    venue: Venue | None = None
    capacity: Capacity | None = None


class FundIn(WriteInput):
    name: Name
    purpose: Purpose
    restricted: bool
    currency: Currency
    corpus: Money


class FundPatch(PatchInput):
    name: Name = None  # type: ignore[assignment]
    purpose: Purpose = None  # type: ignore[assignment]


class CampaignIn(WriteInput):
    title: Name
    fund_id: RecordId | None
    goal: PositiveMoney
    currency: Currency
    starts_on: Day
    ends_on: Day

    @model_validator(mode="after")
    def rules(self) -> Self:
        if self.ends_on < self.starts_on:
            raise invalid_field("endsOn")
        return self


class CampaignPatch(PatchInput):
    title: Name = None  # type: ignore[assignment]
    fund_id: RecordId | None = None
    goal: PositiveMoney = None  # type: ignore[assignment]
    starts_on: Day = None  # type: ignore[assignment]
    ends_on: Day = None  # type: ignore[assignment]


class DonationIn(WriteInput):
    alumnus_id: RecordId | None
    donor_name: Name | None
    campaign_id: RecordId | None
    fund_id: RecordId | None
    amount: PositiveMoney
    currency: Currency
    method: OfflineMethod
    anonymous: bool
    receipt_number: Receipt | None
    received_at: UtcInstant

    @model_validator(mode="after")
    def rules(self) -> Self:
        if (self.alumnus_id is None) != (self.donor_name is not None):
            raise invalid_field("donorName")
        return self


class ConsentIn(WriteInput):
    consent_to_contact: bool


class AlumnusStatusIn(WriteInput):
    status: AlumnusStatus


class EventStatusIn(WriteInput):
    status: EventStatus


class CampaignStatusIn(WriteInput):
    status: CampaignStatus


class RefundIn(WriteInput):
    pass


class SegmentDecision(WriteInput):
    decision: Literal["accepted", "dismissed"]


class DraftDecision(WriteInput):
    decision: Literal["accepted", "edited", "rejected"]
    subject: Subject | None = None
    body: Body | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        paths = []
        for name in ("subject", "body"):
            if self.decision == "edited":
                if getattr(self, name) is None:
                    paths.append(name)
            elif name in self.model_fields_set:
                paths.append(name)
        if paths:
            raise invalid_field(*paths)
        return self


class AlumnusOut(Contract):
    id: str
    tenant_id: str
    person_id: str | None
    learner_id: str | None
    name: str
    graduation_year: int
    programme_id: str | None
    email: str | None
    phone: str | None
    consent_to_contact: bool
    consent_at: datetime | None
    city: str | None
    country: str | None
    employer: str | None
    status: str
    created_at: datetime
    updated_at: datetime


class EventOut(Contract):
    id: str
    tenant_id: str
    title: str
    mode: str
    starts_at: datetime
    ends_at: datetime
    venue: str | None
    capacity: int | None
    status: str
    created_at: datetime


class FundOut(Contract):
    id: str
    tenant_id: str
    name: str
    purpose: str
    restricted: bool
    currency: str
    corpus: int
    created_at: datetime


class CampaignOut(Contract):
    id: str
    tenant_id: str
    title: str
    fund_id: str | None
    goal: int
    currency: str
    starts_on: date
    ends_on: date
    status: str
    created_at: datetime
    updated_at: datetime


class DonationOut(Contract):
    id: str
    tenant_id: str
    alumnus_id: str | None
    donor_name: str | None
    campaign_id: str | None
    fund_id: str | None
    amount: int
    currency: str
    method: str
    provider_reference: str | None
    anonymous: bool
    receipt_number: str | None
    received_at: datetime
    refunded_at: datetime | None


class SegmentOut(Contract):
    id: str
    tenant_id: str
    name: str
    alumnus_ids: list[str]
    reasons: list[str]
    decision: str
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime
    ai_generated: Literal[True]

    @classmethod
    def model_validate(cls, obj: Any, **kwargs: Any) -> Self:
        # The AI marker is derived from the stored suggestion, but required on the wire.
        if isinstance(obj, Segment):
            obj = {
                field.alias or name: True if name == "ai_generated" else getattr(obj, name)
                for name, field in cls.model_fields.items()
            }
        elif isinstance(obj, dict) and "aiGenerated" not in obj and "ai_generated" not in obj:
            # The service maps the stored segment to a dict after filtering member consent.
            obj = {**obj, "aiGenerated": True}
        return super().model_validate(obj, **kwargs)


class DraftOut(Contract):
    id: str
    tenant_id: str
    campaign_id: str
    locale: str
    subject: str
    body: str
    reasons: list[str]
    decision: str
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime
    ai_generated: Literal[True]

    @classmethod
    def model_validate(cls, obj: Any, **kwargs: Any) -> Self:
        # The AI marker is derived from the stored suggestion, but required on the wire.
        if isinstance(obj, Draft):
            obj = {
                field.alias or name: True if name == "ai_generated" else getattr(obj, name)
                for name, field in cls.model_fields.items()
            }
        return super().model_validate(obj, **kwargs)

    @field_validator("locale")
    @classmethod
    def valid_locale(cls, value: str) -> str:
        check(is_locale(value), "Must be a canonical BCP 47 locale, e.g. en-IN")
        return value
