"""M66 overnight stay contracts and write validation (NEX-833)."""

from datetime import date
from typing import Annotated, Literal, Self

from pydantic import BeforeValidator, Field, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import RecordId, WriteInput, _trimmed
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m66.journey_schemas import PersonKind

RoomOccupantKind = Literal["learner", "staff"]
RoomChangeReason = Literal["rebalance", "supervision", "maintenance", "family_request", "other"]
StayCheckKind = Literal["night_check", "morning_check"]
CHANGE_REASONS: list[RoomChangeReason] = ["rebalance", "supervision", "maintenance", "family_request", "other"]

StayPlaceLabel = Annotated[str, BeforeValidator(_trimmed(100))]
RoomLabel = Annotated[str, BeforeValidator(_trimmed(60))]


class TripStayRoomIn(WriteInput):
    stay_place: StayPlaceLabel
    label: RoomLabel
    beds: Annotated[int, Field(ge=1, le=30)]
    occupant_kind: RoomOccupantKind


class TripNightDutyIn(WriteInput):
    night: date
    staff_profile_ids: Annotated[list[RecordId], Field(max_length=20)]

    @model_validator(mode="after")
    def unique_staff(self) -> Self:
        if len(set(self.staff_profile_ids)) != len(self.staff_profile_ids):
            raise invalid_field("staffProfileIds")
        return self


class TripStaysPlanIn(WriteInput):
    trip_version: Annotated[int, Field(ge=1)]
    rooms: Annotated[list[TripStayRoomIn], Field(min_length=1, max_length=100)] | None = None
    duties: Annotated[list[TripNightDutyIn], Field(max_length=60)] = Field(default_factory=list)

    @model_validator(mode="after")
    def rules(self) -> Self:
        if self.rooms is not None:
            seen_rooms: set[tuple[str, str]] = set()
            for r in self.rooms:
                pair = (r.stay_place.casefold(), r.label.casefold())
                if pair in seen_rooms:
                    raise invalid_field("rooms")
                seen_rooms.add(pair)
        seen_nights: set[date] = set()
        for d in self.duties:
            if d.night in seen_nights:
                raise invalid_field("duties")
            seen_nights.add(d.night)
        return self


class TripRoomPlacementIn(WriteInput):
    trip_version: Annotated[int, Field(ge=1)]
    person_kind: PersonKind
    person_ref_id: RecordId
    room_id: RecordId
    from_night: date
    change_reason: RoomChangeReason | None = None


class TripStayRoomOut(Contract):
    id: str
    position: int
    stay_place: str
    label: str
    beds: int
    occupant_kind: RoomOccupantKind


class TripStayDutyStaffOut(Contract):
    staff_profile_id: str
    name: str


class TripStayOccupantOut(Contract):
    person_kind: PersonKind
    person_ref_id: str
    name: str


class TripStayNightRoomOut(Contract):
    room_id: str
    stay_place: str
    label: str
    beds: int
    occupant_kind: RoomOccupantKind
    occupants: list[TripStayOccupantOut]


class TripStayUnassignedLearnerOut(Contract):
    learner_id: str
    name: str


class TripStayRoomCountOut(Contract):
    room_id: str
    stay_place: str
    label: str
    occupant_kind: RoomOccupantKind
    expected_count: int
    confirmed_count: int
    missing_count: int


class TripStayCheckSummaryOut(Contract):
    checkpoint_id: str
    kind: StayCheckKind
    expected_count: int
    confirmed_count: int
    missing_count: int
    cleared: bool
    room_counts: list[TripStayRoomCountOut]
    unassigned_expected: int
    unassigned_confirmed: int


class TripStayNightOut(Contract):
    night: date
    duty_staff: list[TripStayDutyStaffOut]
    has_duty: bool
    can_check: bool
    rooms: list[TripStayNightRoomOut]
    unassigned_learners: list[TripStayUnassignedLearnerOut]
    night_check: TripStayCheckSummaryOut | None
    morning_check: TripStayCheckSummaryOut | None


class TripStaysViewOut(Contract):
    trip_id: str
    trip_version: int
    overnight: bool
    time_zone: str
    can_manage: bool
    rooms: list[TripStayRoomOut]
    nights: list[TripStayNightOut]
    nights_without_duty: list[date]
    unchecked_count: int
    change_reasons: list[RoomChangeReason]
