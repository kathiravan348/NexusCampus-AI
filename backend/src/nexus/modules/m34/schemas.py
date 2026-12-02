"""Frozen M34 wire shapes from contracts/src/proctoring.ts (D96, NEX-285). Server-only replay keys are never fields."""

from datetime import UTC, date, datetime
from typing import Annotated, Literal, Self

from pydantic import ConfigDict, Field, StrictStr, StringConstraints, field_validator, model_validator

from nexus.core.schemas import Contract
from nexus.core.validation import check

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Provider = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_-]{1,31}$")]
NoticeVersion = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32)]
Reason = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
IdentityCheckMode = Literal["none", "staff_photo_match", "id_document_view"]
RecordingMode = Literal["none", "screen", "screen_and_camera"]
IdentityResult = Literal["not_required", "pending", "verified", "not_verified"]
SessionStatus = Literal["waiting", "in_progress", "ended"]
FlagKind = Literal[
    "tab_switch",
    "window_blur",
    "copy_paste",
    "device_disconnected",
    "no_person_visible",
    "another_person_visible",
    "other_voices",
    "other",
]
FlagSource = Literal["browser", "ai", "staff"]
FlagReview = Literal["pending", "dismissed", "upheld"]
NOTE_MAX = 1000


def _note_ok(value: str | None) -> bool:
    """Trimmed, 1 to 1,000 UTF-16 code units (zod `.max`); PostgreSQL text cannot hold NUL."""
    if value is None:
        return True
    return chr(0) not in value and len(value) >= 1 and len(value.encode("utf-16-le")) // 2 <= NOTE_MAX


class ProctoringSettingsOut(Contract):
    tenant_id: Id
    test_id: Id
    provider: Provider
    identity_check: IdentityCheckMode
    browser_lock: bool
    recording: RecordingMode
    retention_days: Annotated[int, Field(ge=1, le=365)] | None
    ai_flagging: bool
    notice_version: NoticeVersion
    updated_by_staff_profile_id: Id
    updated_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check((self.recording != "none") == (self.retention_days is not None), "retentionDays must match recording")
        check(not self.ai_flagging or self.recording != "none", "AI flagging needs a recording to work from")
        return self


class ProctoringSessionOut(Contract):
    id: Id
    tenant_id: Id
    test_id: Id
    attempt_id: Id
    learner_id: Id
    status: SessionStatus
    notice_version: NoticeVersion
    notice_accepted_at: datetime | None
    identity_result: IdentityResult
    identity_checked_by_staff_profile_id: Id | None
    identity_checked_at: datetime | None
    started_at: datetime | None
    ended_at: datetime | None

    @model_validator(mode="after")
    def _rules(self) -> Self:
        started = self.status != "waiting"
        decided = self.identity_result in ("verified", "not_verified")
        check(started == (self.notice_accepted_at is not None), "noticeAcceptedAt must match status")
        check(
            decided == (self.identity_checked_by_staff_profile_id is not None)
            and decided == (self.identity_checked_at is not None),
            "a person and a time are recorded exactly when identity is decided",
        )
        check(started == (self.started_at is not None), "startedAt must match status")
        check((self.status == "ended") == (self.ended_at is not None), "endedAt must match status")
        check(
            self.started_at is None or self.ended_at is None or self.ended_at >= self.started_at,
            "endedAt is before startedAt",
        )
        return self


class RecordingSegmentOut(Contract):
    """Metadata of one recorded segment; no storage key or URL."""

    id: Id
    tenant_id: Id
    session_id: Id
    kind: Literal["screen", "camera"]
    started_at: datetime
    ended_at: datetime
    size_bytes: Annotated[int, Field(ge=1, le=10_000_000_000)]
    delete_on: date

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(self.ended_at > self.started_at, "endedAt must be after startedAt")
        check(self.delete_on >= self.started_at.astimezone(UTC).date(), "deleteOn is before the recording")
        return self


class ProctoringFlagOut(Contract):
    id: Id
    tenant_id: Id
    session_id: Id
    kind: FlagKind
    source: FlagSource
    ai_generated: bool
    confidence_bps: Annotated[int, Field(ge=0, le=10000)] | None
    reason: Reason
    occurred_at: datetime
    offset_seconds: Annotated[int, Field(ge=0)]
    review: FlagReview
    reviewed_by_staff_profile_id: Id | None
    reviewed_at: datetime | None
    review_note: str | None

    @model_validator(mode="after")
    def _rules(self) -> Self:
        reviewed = self.review != "pending"
        check(_note_ok(self.review_note), "reviewNote is not valid")
        check(self.ai_generated == (self.source == "ai"), "aiGenerated is true exactly for AI flags")
        check((self.source == "ai") == (self.confidence_bps is not None), "confidenceBps is set exactly for AI flags")
        check(
            reviewed == (self.reviewed_by_staff_profile_id is not None) and reviewed == (self.reviewed_at is not None),
            "a person and a time are recorded exactly when the flag is reviewed",
        )
        check(self.reviewed_at is None or self.reviewed_at >= self.occurred_at, "reviewedAt is before occurredAt")
        check(self.review != "upheld" or self.review_note is not None, "an upheld flag needs a note")
        return self


class FlagReviewIn(Contract):
    """`FlagReviewInput`; the note is personal data (V-7), so errors carry field paths only."""

    model_config = ConfigDict(hide_input_in_errors=True, validate_by_alias=True, validate_by_name=False)
    review: Literal["dismissed", "upheld"]
    note: StrictStr | None

    @field_validator("note")
    @classmethod
    def _note(cls, value: str | None) -> str | None:
        trimmed = None if value is None else value.strip()
        check(_note_ok(trimmed), "invalid note")
        return trimmed

    @model_validator(mode="after")
    def _upheld(self) -> Self:
        check(self.review != "upheld" or self.note is not None, "An upheld flag needs a note")
        return self


class IdentityDecisionIn(Contract):
    model_config = ConfigDict(hide_input_in_errors=True, validate_by_alias=True, validate_by_name=False)
    result: Literal["verified", "not_verified"]
