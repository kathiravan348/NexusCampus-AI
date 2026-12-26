"""The client must name the revision it saw."""

from datetime import date, datetime
from typing import Literal

from pydantic import Field

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import Day, RecordId, WriteInput
from nexus.modules.m80.reader_schemas import ScanOut


class Change(WriteInput):
    device_id: RecordId
    version: int = Field(ge=0)
    action: Literal["assign", "handover", "takeover", "missed", "wrong"]
    target_id: RecordId | None = None
    backups: list[RecordId] = Field(default_factory=list, max_length=50)
    link_id: RecordId | None = None
    day: Day | None = None


class Choice(Contract):
    id: str
    name: str


class Summary(Contract):
    id: str
    version: int
    action: str
    changed_at: datetime
    day: date | None
    subject: str | None


class Rota(Contract):
    scans: list[ScanOut]
    device_id: str
    name: str
    version: int
    holder: Choice | None
    backups: list[Choice]
    candidates: list[Choice]
    mine: bool
    can_take: bool
    manage: bool
    people: list[Choice]
    recent: list[Summary]
