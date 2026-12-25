"""M66 journey attendance checkpoint contracts and write validation."""

from datetime import date, datetime
from itertools import pairwise
from typing import Annotated, Literal, Self

from pydantic import BeforeValidator, Field, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import ClientId, RecordId, UtcInstant, WriteInput, _trimmed
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m66.schemas import Short, Status, Summary

PlanCheckpointKind = Literal["departure", "bus", "stop", "activity", "return"]
CheckpointKind = Literal["departure", "bus", "stop", "activity", "return", "night_check", "morning_check"]
PersonKind = Literal["learner", "staff", "helper"]
JourneyMarkStatus = Literal["present", "missing"]
JourneyPersonStateStatus = Literal["unmarked", "present", "missing"]

HelperName = Annotated[str, BeforeValidator(_trimmed(120))]
HelperRole = Annotated[str, BeforeValidator(_trimmed(60))]


class JourneyPersonRef(WriteInput):
    kind: PersonKind
    ref_id: RecordId


class JourneyPersonRefOut(Contract):
    kind: PersonKind
    ref_id: str


class JourneyCheckpointIn(WriteInput):
    kind: PlanCheckpointKind
    name: Short
    place: Short
    planned_at: UtcInstant | None = None


class JourneyHelperIn(WriteInput):
    name: HelperName
    role_label: HelperRole


class JourneyPlanIn(WriteInput):
    trip_version: Annotated[int, Field(ge=1)]
    checkpoints: Annotated[list[JourneyCheckpointIn], Field(min_length=1, max_length=50)]
    helpers: Annotated[list[JourneyHelperIn], Field(max_length=30)] = Field(default_factory=list)

    @model_validator(mode="after")
    def rules(self) -> Self:
        planned = [c.planned_at for c in self.checkpoints if c.planned_at is not None]
        if any(a > b for a, b in pairwise(planned)):
            raise invalid_field("checkpoints")
        seen: set[tuple[str, str]] = set()
        for helper in self.helpers:
            pair = (helper.name.casefold(), helper.role_label.casefold())
            if pair in seen:
                raise invalid_field("helpers")
            seen.add(pair)
        return self


class JourneyMarkIn(WriteInput):
    trip_id: RecordId
    trip_version: Annotated[int, Field(ge=1)]
    checkpoint_id: RecordId
    person_kind: PersonKind
    person_ref_id: RecordId
    status: JourneyMarkStatus
    recorded_at: UtcInstant
    client_id: ClientId
    device_id: RecordId
    bus_id: RecordId | None = None
    group_id: RecordId | None = None


class JourneyClearanceIn(WriteInput):
    trip_id: RecordId
    trip_version: Annotated[int, Field(ge=1)]
    checkpoint_id: RecordId
    cleared_at: UtcInstant
    excepted_people: Annotated[list[JourneyPersonRef], Field(max_length=550)] = Field(default_factory=list)
    reason: Summary | None = None
    client_id: ClientId
    device_id: RecordId

    @model_validator(mode="after")
    def rules(self) -> Self:
        pairs = [(p.kind, p.ref_id) for p in self.excepted_people]
        if len(set(pairs)) != len(pairs):
            raise invalid_field("exceptedPeople")
        if bool(self.excepted_people) != (self.reason is not None):
            raise invalid_field("reason")
        return self


class JourneyParticipantOut(Contract):
    kind: PersonKind
    ref_id: str
    name: str
    role_label: str | None


class JourneyPersonStateOut(Contract):
    kind: PersonKind
    ref_id: str
    name: str
    role_label: str | None
    status: JourneyPersonStateStatus
    recorded_at: datetime | None
    recorded_by_staff_profile_id: str | None
    recorded_by_name: str | None
    bus_id: str | None = None
    bus_label: str | None = None
    group_id: str | None = None
    group_label: str | None = None


class JourneyBusCountOut(Contract):
    bus_id: str
    label: str
    expected_count: int
    confirmed_count: int
    missing_count: int


class JourneyGroupCountOut(Contract):
    group_id: str
    bus_id: str
    label: str
    staff_name: str
    expected_count: int
    confirmed_count: int
    missing_count: int


class JourneyUnplacedCountOut(Contract):
    expected_count: int
    confirmed_count: int
    missing_count: int


class JourneyClearanceSummaryOut(Contract):
    id: str
    cleared_at: datetime
    cleared_by_staff_profile_id: str
    cleared_by_name: str
    excepted_people: list[JourneyPersonRefOut]
    has_reason: bool


class JourneyCheckpointOut(Contract):
    id: str
    position: int
    kind: CheckpointKind
    name: str
    place: str
    planned_at: datetime | None
    stay_night: date | None = None
    expected_count: int
    confirmed_count: int
    missing_count: int
    people: list[JourneyPersonStateOut]
    cleared: bool
    clearance: JourneyClearanceSummaryOut | None
    bus_counts: list[JourneyBusCountOut] = Field(default_factory=list)
    group_counts: list[JourneyGroupCountOut] = Field(default_factory=list)
    unplaced_count: JourneyUnplacedCountOut | None = None


class JourneyViewOut(Contract):
    trip_id: str
    trip_title: str
    trip_status: Status
    trip_version: int
    leader_staff_profile_id: str
    can_plan: bool
    can_record: bool
    is_leader: bool
    plan_locked: bool
    participants: list[JourneyParticipantOut]
    checkpoints: list[JourneyCheckpointOut]


class JourneyExceptionDetailOut(Contract):
    clearance_id: str
    checkpoint_id: str
    cleared_at: datetime
    cleared_by_staff_profile_id: str
    cleared_by_name: str
    excepted_people: list[JourneyPersonRefOut]
    reason: str | None


class JourneyExceptionsOut(Contract):
    trip_id: str
    trip_version: int
    items: list[JourneyExceptionDetailOut]
