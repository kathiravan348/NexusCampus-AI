"""M92 answers and inputs (`frontend/packages/contracts/src/cameras.ts`). No answer says how to reach a recorder."""

from datetime import date, datetime, timedelta
from ipaddress import AddressValueError, IPv4Address, IPv4Network
from typing import Annotated, Literal, Self

from pydantic import AfterValidator, BeforeValidator, Field, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m51.schemas import ClockTime
from nexus.modules.m60.write_router import Day, RecordId, WriteInput, _trimmed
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
    #: Only for `rtsp`, which has no standard name for a stream: its path, with `{channel}` for the camera's number.
    video_path: Annotated[str, Field(pattern=r"^/[!-\"$-~]{0,199}$")] | None = None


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


class ClassroomRuleOut(Contract):
    id: str
    tenant_id: str
    institution_id: str
    basis: str
    confirmed_by_staff_profile_id: str
    confirmed_at: datetime
    ended_at: datetime | None


class ViewerRow(Contract):
    id: str
    tenant_id: str
    institution_id: str
    campus_id: str
    staff_profile_id: str
    camera_ids: list[str]
    weekdays: list[int]
    start_time: ClockTime
    end_time: ClockTime
    from_: date = Field(alias="from")
    to: date
    chosen_by_staff_profile_id: str
    created_at: datetime
    ended_at: datetime | None


class ViewerOut(ViewerRow):
    staff_name: str
    chosen_by_name: str
    #: The roles of the person still allow every camera of the choice.
    qualifies: bool


class InstitutionOption(Contract):
    id: str
    name: str
    #: The confirmation in force; `null`: classrooms are locked.
    rule: ClassroomRuleOut | None
    confirmed_by_name: str | None
    may_change: bool


class CampusChoice(Contract):
    id: str
    name: str
    institution_id: str


class CameraChoice(Contract):
    id: str
    name: str
    campus_id: str
    place_kind: PlaceKind
    active: bool


class PersonChoice(Contract):
    staff_profile_id: str
    name: str
    #: Where the person may be chosen for cameras outside classrooms, and for classroom cameras.
    campus_ids: list[str]
    classroom_campus_ids: list[str]


class ViewerChoicesOut(Contract):
    institutions: list[InstitutionOption]
    campuses: list[CampusChoice]
    cameras: list[CameraChoice]
    people: list[PersonChoice]


class NoticeCampus(Contract):
    name: str
    places: list[PlaceKind]


class NoticeOut(Contract):
    campuses: list[NoticeCampus]


class ClassroomRuleIn(WriteInput):
    institution_id: RecordId
    basis: Annotated[str, BeforeValidator(_trimmed(500))]
    rules_checked: Literal[True]
    people_told: Literal[True]


class ViewerIn(WriteInput):
    staff_profile_id: RecordId
    camera_ids: Annotated[list[RecordId], Field(min_length=1, max_length=100)]
    weekdays: Annotated[list[Annotated[int, Field(ge=1, le=7)]], Field(min_length=1, max_length=7)]
    start_time: ClockTime
    end_time: ClockTime
    from_: Day = Field(alias="from")
    to: Day

    @model_validator(mode="after")
    def _fits(self) -> Self:
        for path, wrong in (
            ("cameraIds", len(set(self.camera_ids)) != len(self.camera_ids)),
            ("weekdays", len(set(self.weekdays)) != len(self.weekdays)),
            ("endTime", self.end_time <= self.start_time),
            ("to", not self.from_ <= self.to <= self.from_ + timedelta(days=366)),
        ):
            if wrong:
                raise invalid_field(path)
        return self
