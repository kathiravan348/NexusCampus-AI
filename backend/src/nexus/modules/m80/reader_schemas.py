"""Only the signed reader may submit the result. Only a manager may link a code."""

from datetime import date, datetime
from typing import Literal

from pydantic import Field

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import Day, RecordId, UtcInstant, WriteInput
from nexus.modules.m80.adapters import Attendance


class LinkIn(WriteInput):
    device_id: RecordId
    profile_id: RecordId
    machine_code: str = Field(pattern=r"^[A-Za-z0-9_-]{1,64}$")
    starts_on: Day
    ends_on: Day


class Candidate(Contract):
    profile_id: str
    name: str
    kind: Literal["learner", "staff"]


class LinkOut(Contract):
    id: str
    device_id: str
    name: str
    starts_on: date
    ends_on: date


class AttendanceBatch(WriteInput):
    adapter: Literal["attendance"]
    sent_at: UtcInstant
    records: list[Attendance] = Field(min_length=1, max_length=100)


class ScanOut(Contract):
    id: str
    device_id: str
    name: str
    direction: Literal["in", "out"]
    scanned_at: datetime
    received_at: datetime
