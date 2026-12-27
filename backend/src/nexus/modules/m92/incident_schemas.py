"""M92 from an incident to the recorder (`frontend/packages/contracts/src/camera-incidents.ts`, D351). No answer names
a visitor or the crew, and none says how to reach a recorder."""

from datetime import datetime
from typing import Literal

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import RecordId, WriteInput

IncidentKind = Literal["bus_sos", "gate_refusal"]
Result = Literal["found", "not_found"]


class CheckRow(Contract):
    id: str
    tenant_id: str
    institution_id: str
    campus_id: str
    incident_kind: IncidentKind
    incident_id: str
    camera_id: str
    result: Result
    staff_profile_id: str
    checked_at: datetime


class LastCheck(Contract):
    result: Result
    checked_by_name: str
    checked_at: datetime


class IncidentCamera(Contract):
    id: str
    name: str
    channel: int
    active: bool
    recorder_name: str
    #: `changed`: the clock was wrong or corrected after the incident. `unknown`: the recorder does not tell it.
    clock: Literal["known", "changed", "unknown"]
    #: Its clock minus ours, at the last check.
    clock_offset_seconds: int | None
    #: What was wrong with this camera, or its recorder, at that moment.
    problems: list[Literal["offline", "covered", "gap"]]
    #: The newest one.
    check: LastCheck | None


class IncidentOut(Contract):
    id: str
    kind: IncidentKind
    #: For `bus_sos` the time of the crew's phone.
    at: datetime
    #: The route of the bus, or the campus of the gate.
    place_name: str
    vehicle_plate: str | None
    cameras: list[IncidentCamera]


class CheckIn(WriteInput):
    incident_kind: IncidentKind
    incident_id: RecordId
    camera_id: RecordId
    result: Result
