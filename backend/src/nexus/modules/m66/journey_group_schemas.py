"""M66 trip buses, small groups, placements and student bus leader schemas (NEX-832)."""

from datetime import datetime
from typing import Annotated, Literal, Self

from pydantic import BeforeValidator, Field, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import ClientId, RecordId, UtcInstant, WriteInput, _trimmed
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m66.group_models import TripPlacement
from nexus.modules.m66.journey_schemas import PersonKind

LEAD = "m52.leader.mark"
BusLabel = Annotated[str, BeforeValidator(_trimmed(80))]
LeaderEvent = Literal["boarded", "got_off"]


class TripBusIn(WriteInput):
    id: RecordId | None = None
    label: BusLabel
    seats: Annotated[int, Field(ge=1, le=200)]
    vehicle_id: RecordId | None = None


class TripGroupIn(WriteInput):
    id: RecordId | None = None
    bus_index: Annotated[int, Field(ge=0, le=19)]
    label: BusLabel
    staff_profile_id: RecordId


class TripPlacementIn(WriteInput):
    trip_version: Annotated[int, Field(ge=1)]
    person_kind: PersonKind
    person_ref_id: RecordId
    bus_id: RecordId
    group_id: RecordId | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if self.person_kind == "learner" and self.group_id is None:
            raise invalid_field("groupId")
        return self


class TripGroupsPlanIn(WriteInput):
    trip_version: Annotated[int, Field(ge=1)]
    buses: Annotated[list[TripBusIn], Field(min_length=1, max_length=20)]
    groups: Annotated[list[TripGroupIn], Field(max_length=50)] = Field(default_factory=list)

    @model_validator(mode="after")
    def rules(self) -> Self:
        if any(g.bus_index >= len(self.buses) for g in self.groups):
            raise invalid_field("groups")
        return self


class StudentLeaderSetupIn(WriteInput):
    trip_version: Annotated[int, Field(ge=1)]
    learner_id: RecordId | None
    minimum_age: Annotated[int, Field(ge=1, le=99)] | None
    active: bool

    @model_validator(mode="after")
    def rules(self) -> Self:
        if (self.learner_id is None) != (self.minimum_age is None):
            raise invalid_field("minimumAge")
        if self.active and self.learner_id is None:
            raise invalid_field("learnerId")
        return self


class StudentLeaderMarkIn(WriteInput):
    trip_id: RecordId
    trip_version: Annotated[int, Field(ge=1)]
    bus_id: RecordId
    checkpoint_id: RecordId
    rider_learner_id: RecordId
    event: LeaderEvent
    recorded_at: UtcInstant
    client_id: ClientId


class StudentLeaderConfirmIn(WriteInput):
    device_id: RecordId


class TripBusOut(Contract):
    id: str
    position: int
    label: str
    seats: int
    used_seats: int
    vehicle_id: str | None
    student_leader_learner_id: str | None
    student_leader_name: str | None
    student_leader_min_age: int | None
    student_leader_active: bool


class TripGroupOut(Contract):
    id: str
    bus_id: str
    position: int
    label: str
    staff_profile_id: str
    staff_name: str


class TripPlacementOut(Contract):
    person_kind: PersonKind
    person_ref_id: str
    name: str
    bus_id: str
    bus_label: str
    group_id: str | None
    group_label: str | None
    effective_at: datetime


class OwnPlacementOut(Contract):
    learner_id: str
    bus_label: str
    group_label: str | None
    leader_bus_id: str | None


class PendingLeaderMarkOut(Contract):
    id: str
    bus_id: str
    bus_label: str
    checkpoint_id: str
    checkpoint_name: str
    rider_learner_id: str
    rider_name: str
    event: LeaderEvent
    recorded_at: datetime


class TripGroupsViewOut(Contract):
    trip_id: str
    trip_version: int
    can_manage: bool
    buses: list[TripBusOut]
    groups: list[TripGroupOut]
    placements: list[TripPlacementOut]
    unplaced_count: int
    pending_leader_marks: list[PendingLeaderMarkOut]
    own_placements: list[OwnPlacementOut]


class StudentBusCheckpointOut(Contract):
    id: str
    name: str
    kind: str


class StudentBusRiderOut(Contract):
    learner_id: str
    name: str
    events: list[LeaderEvent]


class StudentBusListOut(Contract):
    trip_id: str
    trip_version: int
    bus_id: str
    bus_label: str
    checkpoints: list[StudentBusCheckpointOut]
    riders: list[StudentBusRiderOut]


class StudentMarkReceiptOut(Contract):
    id: str


def latest_placements(
    rows: list[TripPlacement], *, before: datetime | None = None
) -> dict[tuple[str, str], TripPlacement]:
    out: dict[tuple[str, str], TripPlacement] = {}
    for row in rows:
        if before is not None and row.effective_at > before:
            continue
        out[(row.person_kind, row.person_ref_id)] = row
    return out
