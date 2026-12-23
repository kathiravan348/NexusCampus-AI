"""M52 transport response and input contracts."""

from datetime import date, datetime
from itertools import pairwise
from typing import Annotated, Any, Literal, Self
from uuid import UUID

from pydantic import BeforeValidator, Field, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m52.models import RouteSuggestion
from nexus.modules.m60.write_router import ClientId, Day, OptionalDay, RecordId, UtcInstant, WriteInput, _trimmed
from nexus.modules.m60.writes import invalid_field


class RouteStopOut(Contract):
    id: str
    name: str
    order: int
    scheduled_time: str
    latitude: float
    longitude: float


class TransportRouteOut(Contract):
    id: str
    tenant_id: str
    campus_id: str
    code: str
    name: str
    direction: str
    active: bool
    stops: list[RouteStopOut]


class VehicleOut(Contract):
    id: str
    tenant_id: str
    plate: str
    seats: int
    kind: str
    tracker_provider: str | None
    fitness_certificate_expires_on: date | None
    active: bool


class DriverAssignmentOut(Contract):
    id: str
    tenant_id: str
    vehicle_id: str
    driver_staff_profile_id: str
    attendant_staff_profile_id: str | None
    valid_from: date
    valid_to: date | None


class StopAssignmentOut(Contract):
    id: str
    tenant_id: str
    learner_id: str
    route_id: str
    stop_id: str
    valid_from: date
    valid_to: date | None
    created_at: datetime


class TransportTripOut(Contract):
    id: str
    tenant_id: str
    route_id: str
    vehicle_id: str
    date: date
    status: str
    started_at: datetime | None
    ended_at: datetime | None
    delay_minutes: int | None


class VehiclePositionOut(Contract):
    trip_id: str
    vehicle_id: str
    at: datetime
    latitude: float
    longitude: float
    speed_kph: float | None


class BoardingScanOut(Contract):
    id: str
    tenant_id: str
    trip_id: str
    learner_id: str
    stop_id: str
    event: str
    method: str
    at: datetime
    client_id: UUID
    device_id: str | None
    recorded_by_staff_profile_id: str


class DelayAlertOut(Contract):
    id: str
    tenant_id: str
    trip_id: str
    delay_minutes: int
    message: str
    sent_at: datetime
    sent_by_staff_profile_id: str
    recipients: int
    delivered: int
    failed: int


class RouteSuggestionOut(Contract):
    id: str
    tenant_id: str
    route_id: str
    kind: str
    summary: str
    reasons: list[str]
    decision: str
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime
    ai_generated: Literal[True]

    @classmethod
    def model_validate(cls, obj: Any, **kwargs: Any) -> Self:
        # The AI marker is derived from the stored suggestion, but required on the wire.
        if isinstance(obj, RouteSuggestion):
            obj = {
                field.alias or name: True if name == "ai_generated" else getattr(obj, name)
                for name, field in cls.model_fields.items()
            }
        return super().model_validate(obj, **kwargs)


type Latitude = Annotated[float, Field(ge=-90, le=90)]
type Longitude = Annotated[float, Field(ge=-180, le=180)]
type Delay = Annotated[int, Field(ge=0, le=600)]


class StopIn(WriteInput):
    id: RecordId
    name: Annotated[str, BeforeValidator(_trimmed(80))]
    order: Annotated[int, Field(ge=1, le=60)]
    scheduled_time: Annotated[str, Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")]
    latitude: Latitude
    longitude: Longitude


class RouteIn(WriteInput):
    campus_id: RecordId
    code: Annotated[str, Field(pattern=r"^[A-Z0-9][A-Z0-9-]{0,15}$")]
    name: Annotated[str, BeforeValidator(_trimmed(200))]
    direction: Literal["to_campus", "from_campus"]
    stops: Annotated[list[StopIn], Field(min_length=2, max_length=60)]
    active: bool

    @model_validator(mode="after")
    def ordered_stops(self) -> Self:
        stops = sorted(self.stops, key=lambda stop: stop.order)
        if (
            len({stop.id for stop in stops}) != len(stops)
            or len({stop.order for stop in stops}) != len(stops)
            or any(a.scheduled_time > b.scheduled_time for a, b in pairwise(stops))
        ):
            raise invalid_field("stops")
        return self


class VehicleIn(WriteInput):
    plate: Annotated[str, Field(pattern=r"^[A-Z0-9][A-Z0-9 -]{1,14}$")]
    seats: Annotated[int, Field(ge=4, le=90)]
    kind: Literal["bus", "minibus", "van", "car"]
    tracker_provider: Annotated[str | None, BeforeValidator(_trimmed(40))]
    fitness_certificate_expires_on: OptionalDay
    active: bool


class DriverIn(WriteInput):
    vehicle_id: RecordId
    driver_staff_profile_id: RecordId
    attendant_staff_profile_id: RecordId | None
    valid_from: Day
    valid_to: OptionalDay

    @model_validator(mode="after")
    def valid_assignment(self) -> Self:
        paths = []
        if self.driver_staff_profile_id == self.attendant_staff_profile_id:
            paths.append("attendantStaffProfileId")
        if self.valid_to is not None and self.valid_to < self.valid_from:
            paths.append("validTo")
        if paths:
            raise invalid_field(*paths)
        return self


class StopAssignmentIn(WriteInput):
    learner_id: RecordId
    route_id: RecordId
    stop_id: RecordId
    valid_from: Day
    valid_to: OptionalDay

    @model_validator(mode="after")
    def valid_assignment(self) -> Self:
        if self.valid_to is not None and self.valid_to < self.valid_from:
            raise invalid_field("validTo")
        return self


class DecisionIn(WriteInput):
    decision: Literal["accepted", "edited", "rejected"]


class TripCancelIn(WriteInput):
    action: Literal["cancel"]


class TripStartIn(WriteInput):
    action: Literal["start"]
    at: UtcInstant
    client_id: ClientId
    device_id: RecordId | None


class TripEndIn(WriteInput):
    action: Literal["end"]
    delay_minutes: Delay | None
    at: UtcInstant
    client_id: ClientId
    device_id: RecordId | None


class BoardingScanIn(WriteInput):
    trip_id: RecordId
    learner_id: RecordId
    stop_id: RecordId
    event: Literal["boarded", "alighted", "absent"]
    method: Literal["card", "qr", "manual"]
    at: UtcInstant
    client_id: ClientId
    device_id: RecordId


class DelayAlertIn(WriteInput):
    trip_id: RecordId
    delay_minutes: Annotated[int, Field(ge=1, le=600)]
    message: Annotated[str, BeforeValidator(_trimmed(300))]
