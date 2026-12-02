"""Frozen M36 wire shapes from contracts/src/live-classes.ts (D96, NEX-287). Server-only columns (scheduler, replay
keys) are never fields, and no shape carries a join link, meeting password or recording storage key.

Summaries are always labelled AI (`aiGenerated: true`); recordings always tell participants they are recorded."""

import re
from datetime import UTC, date, datetime
from itertools import pairwise
from typing import Annotated, Literal, Self

from pydantic import (
    ConfigDict,
    Field,
    StrictBool,
    StrictStr,
    StringConstraints,
    ValidationInfo,
    field_validator,
    model_validator,
)

from nexus.core.schemas import Contract
from nexus.core.validation import check, is_locale

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
InId = Annotated[StrictStr, StringConstraints(min_length=1, max_length=128)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
SessionStatus = Literal["scheduled", "live", "ended", "cancelled"]
RecordingStatus = Literal["processing", "ready", "failed", "deleted"]
CapabilityTier = Literal["fast", "balanced", "reasoning", "embedding", "multimodal"]
Provider = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_-]{1,31}$")]
UTC_TEXT = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z")
HOSTS_MAX = 10


def _unique(values: list[str]) -> bool:
    return len(set(values)) == len(values)


class LiveSessionIn(Contract):
    """`LiveSessionInput`: only the fields the host controls; strict JSON types, field paths only in errors."""

    model_config = ConfigDict(hide_input_in_errors=True, validate_by_alias=True, validate_by_name=False)
    course_space_id: InId | None
    title: Annotated[StrictStr, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    scheduled_start: datetime
    scheduled_end: datetime
    host_staff_profile_ids: Annotated[list[InId], Field(min_length=1, max_length=HOSTS_MAX)]
    recording_enabled: StrictBool
    attendance_from_joins: StrictBool

    @field_validator("scheduled_start", "scheduled_end", mode="before")
    @classmethod
    def _utc_text(cls, value: object) -> object:
        # `z.iso.datetime()`: ISO text in UTC with `Z`; offsets and other shapes are rejected.
        if not isinstance(value, str) or not UTC_TEXT.fullmatch(value):
            raise ValueError("Expected an ISO date-time in UTC")
        return value

    @field_validator("scheduled_end")
    @classmethod
    def _after_start(cls, value: datetime, info: ValidationInfo) -> datetime:
        start = info.data.get("scheduled_start")
        check(start is None or value > start, "scheduledEnd must be after scheduledStart")
        return value

    @field_validator("host_staff_profile_ids")
    @classmethod
    def _hosts(cls, value: list[str]) -> list[str]:
        check(_unique(value), "ids must be unique")
        return value


class LiveSessionOut(Contract):
    id: Id
    tenant_id: Id
    course_space_id: Id | None
    title: Title
    scheduled_start: datetime
    scheduled_end: datetime
    host_staff_profile_ids: Annotated[list[Id], Field(min_length=1, max_length=HOSTS_MAX)]
    recording_enabled: bool
    attendance_from_joins: bool
    timetable_slot_id: Id | None
    provider: Provider
    external_meeting_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)] | None
    status: SessionStatus
    actual_start: datetime | None
    actual_end: datetime | None
    created_at: datetime
    updated_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(self.updated_at >= self.created_at, "updatedAt is before createdAt")
        check(self.scheduled_end > self.scheduled_start, "scheduledEnd must be after scheduledStart")
        check(_unique(self.host_staff_profile_ids), "ids must be unique")
        check(
            (self.status in ("live", "ended")) == (self.actual_start is not None),
            "actualStart is set exactly when the session is live or ended",
        )
        check((self.status == "ended") == (self.actual_end is not None), "actualEnd is set exactly when ended")
        check(
            self.actual_start is None or self.actual_end is None or self.actual_end >= self.actual_start,
            "actualEnd is before actualStart",
        )
        return self


class LiveJoinOut(Contract):
    id: Id
    tenant_id: Id
    session_id: Id
    profile_id: Id
    role: Literal["host", "participant"]
    joined_at: datetime
    left_at: datetime | None
    duration_seconds: Annotated[int, Field(ge=0)]

    @model_validator(mode="after")
    def _rules(self) -> Self:
        if self.left_at is not None:
            check(self.left_at >= self.joined_at, "leftAt is before joinedAt")
            span = int((self.left_at - self.joined_at).total_seconds())
            check(self.duration_seconds <= span, "durationSeconds is longer than the time between joining and leaving")
        return self


class LiveRecordingOut(Contract):
    id: Id
    tenant_id: Id
    session_id: Id
    status: RecordingStatus
    duration_seconds: Annotated[int, Field(ge=0)] | None
    size_bytes: Annotated[int, Field(ge=1)] | None
    delete_on: date
    visible_to_learners: bool
    notice_shown_to_participants: Literal[True]
    created_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(self.delete_on >= self.created_at.astimezone(UTC).date(), "deleteOn is before the recording")
        return self


class LiveChapterOut(Contract):
    title: Title
    start_seconds: Annotated[int, Field(ge=0)]


class LiveSummaryOut(Contract):
    id: Id
    tenant_id: Id
    session_id: Id
    recording_id: Id
    ai_generated: Literal[True]
    tier: CapabilityTier
    language: str
    summary: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000)]
    chapters: Annotated[list[LiveChapterOut], Field(max_length=50)]
    status: Literal["draft", "published"]
    published_by_staff_profile_id: Id | None
    published_at: datetime | None
    created_at: datetime

    @field_validator("language")
    @classmethod
    def _language(cls, value: str) -> str:
        check(is_locale(value), "Must be a canonical BCP 47 locale, e.g. en-IN")
        return value

    @model_validator(mode="after")
    def _rules(self) -> Self:
        starts = [chapter.start_seconds for chapter in self.chapters]
        check(all(a < b for a, b in pairwise(starts)), "chapters start in ascending order")
        published = self.status == "published"
        check(
            published == (self.published_by_staff_profile_id is not None)
            and published == (self.published_at is not None),
            "a person and a time are recorded exactly when the summary is published",
        )
        check(self.published_at is None or self.published_at >= self.created_at, "publishedAt is before createdAt")
        return self
