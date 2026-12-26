"""Locations belong only to active transport trips."""

from datetime import datetime
from typing import Literal

from pydantic import Field

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import RecordId, UtcInstant, WriteInput
from nexus.modules.m80.messages import PositionIn

Source = Literal["tracker", "gps", "driver", "staff"]


class Settings(WriteInput):
    vehicle_id: RecordId
    main: Source
    backup: Source | None
    silence: int = Field(ge=30, le=3600)
    days: int | None = Field(ge=1, le=36500)


class Registration(WriteInput):
    vehicle_id: RecordId
    source: Literal["tracker", "gps"]
    certificate: str | None = Field(max_length=4096)


class Expiry(WriteInput):
    vehicle_id: RecordId
    trip_id: RecordId
    at: UtcInstant
    days: int = Field(ge=1, le=36500)


class Status(Contract):
    vehicle_id: str
    main: str
    backup: str | None
    silence: int
    days: int | None
    active: str | None
    registered: list[str]


class Phone(Contract):
    trip_id: str
    vehicle_id: str
    route: str
    source: str
    available: bool


class Sample(PositionIn):
    trip_id: RecordId
    vehicle_id: RecordId
    source: Literal["staff", "driver"]


class Receipt(Contract):
    at: datetime
    accepted: bool
