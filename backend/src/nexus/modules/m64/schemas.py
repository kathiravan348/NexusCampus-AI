"""M64 activities contracts."""

from datetime import date, datetime
from typing import Annotated, Any, Literal, Self
from uuid import UUID

from pydantic import BeforeValidator, Field, model_validator
from pydantic.alias_generators import to_camel

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import ClientId, RecordId, UtcInstant, WriteInput, _trimmed
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m64.models import EventPlanDraft

Kind = Literal["academic", "cultural", "sports", "community", "open_day", "other"]
Audience = Literal["learners", "staff", "guardians", "alumni", "public"]
EventStatus = Literal["draft", "published", "cancelled", "completed"]
Attendee = Literal["learner", "staff", "guardian", "guest"]
Payment = Literal["free", "wallet", "online"]
Name = Annotated[str, BeforeValidator(_trimmed(200))]
Short = Annotated[str, BeforeValidator(_trimmed(100))]
Capacity = Annotated[int, Field(ge=1, le=100000)]
Price = Annotated[int, Field(ge=0, le=9007199254740991)]
Currency = Annotated[str, Field(pattern=r"^[A-Z]{3}$")]
Audiences = Annotated[list[Audience], Field(min_length=1, max_length=5)]
Leaders = Annotated[list[RecordId], Field(min_length=1, max_length=5)]


class Section(WriteInput):
    title: Annotated[str, BeforeValidator(_trimmed(80))]
    body: Annotated[str, BeforeValidator(_trimmed(2000))]


class CampusEventOut(Contract):
    id: str
    tenant_id: str
    campus_id: str | None
    title: str
    kind: str
    starts_at: datetime
    ends_at: datetime
    venue: str
    audiences: list[str]
    capacity: int | None
    ticket_price: int | None
    currency: str | None
    status: str
    created_by_staff_profile_id: str
    created_at: datetime
    updated_at: datetime


class ClubOut(Contract):
    id: str
    tenant_id: str
    name: str
    category: str
    meeting_pattern: str | None
    max_members: int | None
    active: bool
    leader_staff_profile_ids: list[str]


class ClubMembershipOut(Contract):
    id: str
    tenant_id: str
    club_id: str
    learner_id: str
    role: str
    joined_on: date
    left_on: date | None


class EventRegistrationOut(Contract):
    id: str
    tenant_id: str
    event_id: str
    attendee_kind: str
    attendee_ref_id: str | None
    guest_name: str | None
    status: str
    ticket_count: int
    payment: str
    wallet_entry_id: str | None
    provider_reference: str | None
    checked_in_at: datetime | None
    client_id: UUID | None
    created_at: datetime
    updated_at: datetime


class HouseOut(Contract):
    id: str
    tenant_id: str
    name: str
    colour: str
    active: bool


class HousePointOut(Contract):
    id: str
    tenant_id: str
    house_id: str
    points: int
    reason: str
    learner_id: str | None
    event_id: str | None
    awarded_by_staff_profile_id: str
    at: datetime


class EventPlanDraftOut(Contract):
    id: str
    tenant_id: str
    event_id: str | None
    sections: list[Section]
    reasons: list[str]
    decision: str
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime
    ai_generated: Literal[True]

    @classmethod
    def model_validate(cls, obj: Any, **kwargs: Any) -> Self:
        # The AI marker is derived from the stored suggestion, but required on the wire.
        if isinstance(obj, EventPlanDraft):
            obj = {
                field.alias or name: True if name == "ai_generated" else getattr(obj, name)
                for name, field in cls.model_fields.items()
            }
        return super().model_validate(obj, **kwargs)


class EventIn(WriteInput):
    campus_id: RecordId | None
    title: Name
    kind: Kind
    starts_at: UtcInstant
    ends_at: UtcInstant
    venue: Short
    audiences: Audiences
    capacity: Capacity | None
    ticket_price: Price | None
    currency: Currency | None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if self.ends_at <= self.starts_at:
            raise invalid_field("endsAt")
        if (self.ticket_price is None) != (self.currency is None):
            raise invalid_field("currency")
        if len(set(self.audiences)) != len(self.audiences):
            raise invalid_field("audiences")
        return self


class EventPatch(WriteInput):
    campus_id: RecordId | None = None
    title: Name | None = None
    kind: Kind | None = None
    starts_at: UtcInstant | None = None
    ends_at: UtcInstant | None = None
    venue: Short | None = None
    audiences: Audiences | None = None
    capacity: Capacity | None = None
    ticket_price: Price | None = None
    currency: Currency | None = None
    status: EventStatus | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if not self.model_fields_set:
            raise invalid_field("")
        for name in self.model_fields_set - {"campus_id", "capacity", "ticket_price", "currency"}:
            if getattr(self, name) is None:
                raise invalid_field(to_camel(name))
        if self.starts_at is not None and self.ends_at is not None and self.ends_at <= self.starts_at:
            raise invalid_field("endsAt")
        if {"ticket_price", "currency"} <= self.model_fields_set and (self.ticket_price is None) != (
            self.currency is None
        ):
            raise invalid_field("currency")
        if self.audiences is not None and len(set(self.audiences)) != len(self.audiences):
            raise invalid_field("audiences")
        return self


class ClubIn(WriteInput):
    name: Name
    category: Annotated[str, BeforeValidator(_trimmed(40))]
    leader_staff_profile_ids: Leaders
    meeting_pattern: Short | None
    max_members: Annotated[int, Field(ge=1, le=500)] | None
    active: bool

    @model_validator(mode="after")
    def rules(self) -> Self:
        if len(set(self.leader_staff_profile_ids)) != len(self.leader_staff_profile_ids):
            raise invalid_field("leaderStaffProfileIds")
        return self


class ClubPatch(WriteInput):
    name: Name | None = None
    category: Annotated[str, BeforeValidator(_trimmed(40))] | None = None
    leader_staff_profile_ids: Leaders | None = None
    meeting_pattern: Short | None = None
    max_members: Annotated[int, Field(ge=1, le=500)] | None = None
    active: bool | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if not self.model_fields_set:
            raise invalid_field("")
        for name in self.model_fields_set - {"meeting_pattern", "max_members"}:
            if getattr(self, name) is None:
                raise invalid_field(to_camel(name))
        if self.leader_staff_profile_ids is not None and len(set(self.leader_staff_profile_ids)) != len(
            self.leader_staff_profile_ids
        ):
            raise invalid_field("leaderStaffProfileIds")
        return self


class MembershipIn(WriteInput):
    club_id: RecordId
    learner_id: RecordId
    role: Literal["member", "captain", "secretary"]


class RegistrationIn(WriteInput):
    event_id: RecordId
    attendee_kind: Attendee
    attendee_ref_id: RecordId | None
    guest_name: Name | None
    ticket_count: Annotated[int, Field(ge=1, le=10)]
    payment: Payment
    provider_reference: Short | None

    @model_validator(mode="after")
    def rules(self) -> Self:
        paths = []
        if (self.attendee_kind != "guest") != (self.attendee_ref_id is not None):
            paths.append("attendeeRefId")
        if (self.attendee_kind == "guest") != (self.guest_name is not None):
            paths.append("guestName")
        if (self.payment == "online") != (self.provider_reference is not None):
            paths.append("providerReference")
        if paths:
            raise invalid_field(*paths)
        return self


class CheckIn(WriteInput):
    at: UtcInstant
    client_id: ClientId
    device_id: RecordId


class PointIn(WriteInput):
    house_id: RecordId
    points: Annotated[int, Field(ge=-500, le=500)]
    reason: Annotated[str, BeforeValidator(_trimmed(200))]
    learner_id: RecordId | None
    event_id: RecordId | None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if self.points == 0:
            raise invalid_field("points")
        return self


class DecisionIn(WriteInput):
    decision: Literal["accepted", "edited", "rejected"]
    sections: Annotated[list[Section], Field(min_length=1, max_length=12)] | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if (self.decision == "edited") != (self.sections is not None) or (
            "sections" in self.model_fields_set and self.sections is None
        ):
            raise invalid_field("sections")
        return self
