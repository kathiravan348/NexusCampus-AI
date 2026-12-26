"""M66 long-journey travel, driving-rule and hired-bus Pydantic contracts (NEX-835)."""

from datetime import date, datetime
from itertools import pairwise
from typing import Annotated, Literal, Self

from pydantic import BeforeValidator, Field, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import RecordId, UtcInstant, WriteInput, _trimmed
from nexus.modules.m60.writes import invalid_field

TravelStopKind = Literal["rest", "meal", "driver_change"]
DriverRole = Literal["primary", "relief"]
BusPaperKind = Literal["registration", "insurance", "permit", "fitness", "driver_licence"]
DrivingRuleStatus = Literal["unconfigured", "within_rule", "breaches_found"]
DrivingBreachKind = Literal["stretch_too_long", "break_too_short", "daily_limit_exceeded"]

REQUIRED_PAPERS: tuple[BusPaperKind, ...] = (
    "registration",
    "insurance",
    "permit",
    "fitness",
    "driver_licence",
)

PlaceText = Annotated[str, BeforeValidator(_trimmed(100))]
CompanyText = Annotated[str, BeforeValidator(_trimmed(120))]
SourceText = Annotated[str, BeforeValidator(_trimmed(200))]
PlateText = Annotated[str, Field(pattern=r"^[A-Z0-9][A-Z0-9 -]{1,14}$")]
PhoneText = Annotated[str, Field(pattern=r"^\+[1-9][0-9]{6,14}$")]
Last4Text = Annotated[str, Field(pattern=r"^[A-Za-z0-9]{4}$")]


class DrivingRuleIn(WriteInput):
    max_drive_minutes: Annotated[int, Field(ge=30, le=720)]
    min_break_minutes: Annotated[int, Field(ge=5, le=240)]
    max_daily_drive_minutes: Annotated[int, Field(ge=60, le=1440)]
    source: SourceText

    @model_validator(mode="after")
    def check_limits(self) -> Self:
        if self.max_daily_drive_minutes < self.max_drive_minutes:
            raise invalid_field("maxDailyDriveMinutes")
        return self


class TripBusStopIn(WriteInput):
    kind: TravelStopKind
    place: PlaceText
    planned_at: UtcInstant
    minutes: Annotated[int, Field(ge=5, le=480)]
    create_checkpoint: bool = False


class TripBusDriverIn(WriteInput):
    role: DriverRole
    staff_profile_id: RecordId | None = None
    starts_at: UtcInstant
    ends_at: UtcInstant

    @model_validator(mode="after")
    def check_range(self) -> Self:
        if self.ends_at <= self.starts_at:
            raise invalid_field("endsAt")
        return self


class TripBusTravelPlanIn(WriteInput):
    trip_version: Annotated[int, Field(ge=1)]
    # Left out: the bus keeps its school vehicle. Null: it has none.
    vehicle_id: RecordId | None = None
    school_phone: PhoneText | None = None
    stops: Annotated[list[TripBusStopIn], Field(max_length=50)] = Field(default_factory=list)
    drivers: Annotated[list[TripBusDriverIn], Field(max_length=20)] = Field(default_factory=list)

    @model_validator(mode="after")
    def check_order(self) -> Self:
        if any(a.planned_at > b.planned_at for a, b in pairwise(self.stops)):
            raise invalid_field("stops")
        return self


class TripBusPaperIn(WriteInput):
    kind: BusPaperKind
    last4: Last4Text
    valid_until: date


class HiredBusIn(WriteInput):
    trip_version: Annotated[int, Field(ge=1)]
    company: CompanyText
    plate: PlateText
    seats: Annotated[int, Field(ge=1, le=200)]
    driver_name: CompanyText
    driver_phone: PhoneText
    school_phone: PhoneText | None = None
    papers: Annotated[list[TripBusPaperIn], Field(max_length=5)] = Field(default_factory=list)

    @model_validator(mode="after")
    def unique_papers(self) -> Self:
        kinds = [p.kind for p in self.papers]
        if len(set(kinds)) != len(kinds):
            raise invalid_field("papers")
        return self


class DrivingRuleOut(Contract):
    institution_id: str
    max_drive_minutes: int
    min_break_minutes: int
    max_daily_drive_minutes: int
    source: str
    verified_by_staff_profile_id: str
    verified_by_name: str
    verified_at: datetime


class DrivingBreachOut(Contract):
    bus_id: str
    bus_label: str
    kind: DrivingBreachKind
    driver_label: str | None
    driver_role: DriverRole
    actual_minutes: int
    limit_minutes: int
    source: str


class TripBusStopOut(Contract):
    id: str
    position: int
    kind: TravelStopKind
    place: str
    planned_at: datetime
    minutes: int
    checkpoint_id: str | None


class TripBusDriverOut(Contract):
    id: str
    position: int
    role: DriverRole
    staff_profile_id: str | None
    driver_name: str | None
    starts_at: datetime
    ends_at: datetime


class TripBusPaperOut(Contract):
    kind: BusPaperKind
    last4: str
    valid_until: date
    valid_for_return: bool
    checked_by_name: str
    checked_at: datetime


class HiredBusSummaryOut(Contract):
    company: str
    plate: str
    seats: int
    has_driver_contact: bool
    papers: list[TripBusPaperOut]
    missing_papers: list[BusPaperKind]
    expired_papers: list[BusPaperKind]
    ready_for_departure: bool


class TripBusTravelOut(Contract):
    bus_id: str
    label: str
    seats: int
    is_hired: bool
    vehicle_id: str | None
    own_vehicle_plate: str | None
    own_fitness_expires_on: date | None
    own_fitness_valid: bool | None
    school_phone: str | None
    stops: list[TripBusStopOut]
    drivers: list[TripBusDriverOut]
    hired: HiredBusSummaryOut | None
    ready_for_departure: bool


class TripTravelViewOut(Contract):
    trip_id: str
    trip_version: int
    return_date: date
    time_zone: str
    can_manage: bool
    can_edit_rule: bool
    driving_rule: DrivingRuleOut | None
    rule_status: DrivingRuleStatus
    breaches: list[DrivingBreachOut]
    buses: list[TripBusTravelOut]
    all_buses_ready: bool


class HiredDriverContactOut(Contract):
    bus_id: str
    bus_label: str
    company: str
    plate: str
    driver_name: str | None
    driver_phone: str | None


class HiredDriverContactsOut(Contract):
    trip_id: str
    trip_version: int
    items: list[HiredDriverContactOut]


class DriverSheetStopOut(Contract):
    kind: TravelStopKind
    place: str
    planned_at: datetime
    minutes: int


class TripDriverSheetOut(Contract):
    trip_title: str
    bus_label: str
    destination: str
    departs_at: datetime
    returns_at: datetime
    time_zone: str
    school_name: str
    school_phone: str | None
    stops: list[DriverSheetStopOut]
