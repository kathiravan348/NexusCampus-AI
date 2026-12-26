"""M92 answers and inputs (`frontend/packages/contracts/src/cameras.ts`). No answer says how to reach a recorder."""

from datetime import datetime
from ipaddress import AddressValueError, IPv4Address, IPv4Network
from typing import Annotated, Literal, Self

from pydantic import AfterValidator, BeforeValidator, Field, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import RecordId, WriteInput, _trimmed
from nexus.modules.m60.writes import invalid_field

Protocol = Literal["onvif", "rtsp"]
PlaceKind = Literal["entrance", "corridor", "outdoor", "hall", "classroom", "vehicle"]
Name = Annotated[str, BeforeValidator(_trimmed(100))]
_SCHOOL_NETWORKS = tuple(IPv4Network(net) for net in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))


def _on_the_school_network(value: str) -> str:
    """A plain private IPv4 address: a name could later lead elsewhere, a public address is not the school's."""
    try:
        address = IPv4Address(value)
    except AddressValueError:
        raise ValueError("Not an address") from None
    if not any(address in network for network in _SCHOOL_NETWORKS):
        raise ValueError("Not a private address")
    return value


class RecorderOut(Contract):
    id: str
    tenant_id: str
    institution_id: str
    campus_id: str
    name: str
    protocol: Protocol
    access_saved: bool
    health: Literal["ok", "unreachable", "sign_in_refused"] | None
    checked_at: datetime | None
    clock_offset_seconds: int | None
    reports: list[Literal["clock", "signal", "picture", "recording"]]
    active: bool
    created_at: datetime


class CameraOut(Contract):
    id: str
    tenant_id: str
    institution_id: str
    campus_id: str
    recorder_id: str
    channel: int
    name: str
    place_kind: PlaceKind
    place_id: str | None
    active: bool
    created_at: datetime


class ProblemOut(Contract):
    id: str
    tenant_id: str
    institution_id: str
    campus_id: str
    recorder_id: str
    camera_id: str | None
    kind: Literal["offline", "sign_in", "clock", "covered", "gap"]
    started_at: datetime
    ended_at: datetime | None


class CampusOption(Contract):
    id: str
    name: str


class RoomOption(Contract):
    id: str
    name: str
    institution_id: str
    campus_id: str | None
    #: A camera may be added here.
    usable: bool


class VehicleOption(Contract):
    id: str
    plate: str
    usable: bool


class PlacesOut(Contract):
    campuses: list[CampusOption]
    rooms: list[RoomOption]
    vehicles: list[VehicleOption]


class AccessIn(WriteInput):
    address: Annotated[str, AfterValidator(_on_the_school_network)]
    port: Annotated[int, Field(ge=1, le=65535)]
    username: Annotated[str, BeforeValidator(_trimmed(100))]
    password: Annotated[str, Field(min_length=1, max_length=200)]


class RecorderIn(WriteInput):
    campus_id: RecordId
    name: Name
    protocol: Protocol
    access: AccessIn


class RecorderChangeIn(WriteInput):
    name: Name
    active: bool
    #: `null` keeps the saved address and sign-in.
    access: AccessIn | None


class CameraIn(WriteInput):
    recorder_id: RecordId
    channel: Annotated[int, Field(ge=1, le=512)]
    name: Name
    place_kind: PlaceKind
    place_id: RecordId | None
    #: The person who adds it says that it shows no private place (D347).
    no_private_view: Literal[True]

    @model_validator(mode="after")
    def _names_its_place(self) -> Self:
        if (self.place_kind in ("classroom", "vehicle")) != (self.place_id is not None):
            raise invalid_field("placeId")
        return self


class CameraChangeIn(WriteInput):
    name: Name
    active: bool
