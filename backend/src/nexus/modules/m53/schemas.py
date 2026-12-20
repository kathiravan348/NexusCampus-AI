"""M53 hostel contracts."""

from datetime import date, datetime, timedelta
from typing import Annotated, Any, Literal, Self
from uuid import UUID

from pydantic import BeforeValidator, Field, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m53.models import AllocationSuggestion
from nexus.modules.m60.write_router import ClientId, Day, OptionalDay, RecordId, UtcInstant, WriteInput, _trimmed
from nexus.modules.m60.writes import invalid_field


class Proposal(Contract):
    learner_id: str
    room_id: str
    bed_number: int


class HostelBlockOut(Contract):
    id: str
    tenant_id: str
    campus_id: str
    name: str
    gender: str
    active: bool
    warden_staff_profile_ids: list[str]


class HostelRoomOut(Contract):
    id: str
    tenant_id: str
    block_id: str
    number: str
    floor: int
    beds: int
    accessible: bool
    active: bool


class BedAllocationOut(Contract):
    id: str
    tenant_id: str
    room_id: str
    bed_number: int
    learner_id: str
    from_date: date
    to_date: date | None
    status: str
    ended_reason: str | None
    allocated_by_staff_profile_id: str
    created_at: datetime


class RollCallOut(Contract):
    id: str
    tenant_id: str
    block_id: str
    kind: str
    taken_at: datetime
    taken_by_staff_profile_id: str
    client_id: UUID
    device_id: str | None


class RollCallMarkOut(Contract):
    id: str
    tenant_id: str
    roll_call_id: str
    learner_id: str
    status: str
    at: datetime
    client_id: UUID
    device_id: str | None


class OutPassOut(Contract):
    id: str
    tenant_id: str
    learner_id: str
    reason: str
    leave_at: datetime
    return_by: datetime
    collector_kind: str
    collector_ref_id: str | None
    status: str
    guardian_approved_at: datetime | None
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    left_at: datetime | None
    returned_at: datetime | None
    created_at: datetime
    updated_at: datetime


class MessSubscriptionOut(Contract):
    id: str
    tenant_id: str
    learner_id: str
    block_id: str
    services: list[str]
    from_date: date
    to_date: date
    diet_tags: list[str]


class AllocationSuggestionOut(Contract):
    id: str
    tenant_id: str
    block_id: str
    proposals: list[Proposal]
    reasons: list[str]
    decision: str
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime
    ai_generated: Literal[True]

    @classmethod
    def model_validate(cls, obj: Any, **kwargs: Any) -> Self:
        # The AI marker is derived from the stored suggestion, but required on the wire.
        if isinstance(obj, AllocationSuggestion):
            obj = {
                field.alias or name: True if name == "ai_generated" else getattr(obj, name)
                for name, field in cls.model_fields.items()
            }
        return super().model_validate(obj, **kwargs)


class HostelBlockIn(WriteInput):
    campus_id: RecordId
    name: Annotated[str, BeforeValidator(_trimmed(200))]
    gender: Literal["male", "female", "mixed"]
    active: bool
    warden_staff_profile_ids: Annotated[list[RecordId], Field(min_length=1, max_length=5)]

    @model_validator(mode="after")
    def unique_wardens(self) -> Self:
        if len(set(self.warden_staff_profile_ids)) != len(self.warden_staff_profile_ids):
            raise invalid_field("wardenStaffProfileIds")
        return self


class HostelRoomIn(WriteInput):
    block_id: RecordId
    number: Annotated[str, BeforeValidator(_trimmed(20))]
    floor: Annotated[int, Field(ge=-2, le=50)]
    beds: Annotated[int, Field(ge=1, le=12)]
    accessible: bool
    active: bool


class BedAllocationIn(WriteInput):
    room_id: RecordId
    bed_number: Annotated[int, Field(ge=1, le=12)]
    learner_id: RecordId
    from_date: Day
    to_date: OptionalDay

    @model_validator(mode="after")
    def dates(self) -> Self:
        if self.to_date is not None and self.to_date < self.from_date:
            raise invalid_field("toDate")
        return self


class BedAllocationEndIn(WriteInput):
    ended_reason: Annotated[str, BeforeValidator(_trimmed(200))]


class MessSubscriptionIn(WriteInput):
    block_id: RecordId
    learner_id: RecordId
    services: Annotated[list[Literal["breakfast", "lunch", "snack", "dinner"]], Field(min_length=1, max_length=4)]
    diet_tags: Annotated[
        list[Literal["vegetarian", "vegan", "halal", "kosher", "jain", "no_onion_garlic"]], Field(max_length=6)
    ]
    from_date: Day
    to_date: Day

    @model_validator(mode="after")
    def rules(self) -> Self:
        paths = []
        if self.to_date < self.from_date:
            paths.append("toDate")
        if len(set(self.services)) != len(self.services):
            paths.append("services")
        if len(set(self.diet_tags)) != len(self.diet_tags):
            paths.append("dietTags")
        if paths:
            raise invalid_field(*paths)
        return self


class RollCallIn(WriteInput):
    block_id: RecordId
    kind: Literal["night", "morning", "other"]
    taken_at: UtcInstant
    client_id: ClientId
    device_id: RecordId


class RollCallMarkIn(WriteInput):
    roll_call_id: RecordId
    learner_id: RecordId
    status: Literal["present", "absent", "on_leave", "sick_bay"]
    at: UtcInstant
    client_id: ClientId
    device_id: RecordId


class OutPassIn(WriteInput):
    learner_id: RecordId
    reason: Annotated[str, BeforeValidator(_trimmed(300))]
    leave_at: UtcInstant
    return_by: UtcInstant
    collector_kind: Literal["guardian", "authorised_person", "staff", "transport"]
    collector_ref_id: RecordId | None

    @model_validator(mode="after")
    def rules(self) -> Self:
        paths = []
        if not timedelta(0) < self.return_by - self.leave_at <= timedelta(days=30):
            paths.append("returnBy")
        if (self.collector_kind in ("guardian", "authorised_person")) != (self.collector_ref_id is not None):
            paths.append("collectorRefId")
        if paths:
            raise invalid_field(*paths)
        return self


class OutPassDecisionIn(WriteInput):
    decision: Literal["approved", "rejected"]


class AllocationDecisionIn(WriteInput):
    decision: Literal["accepted", "edited", "rejected"]
