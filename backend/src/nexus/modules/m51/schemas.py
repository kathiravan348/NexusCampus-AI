"""Response shapes for the frozen M51 cover contract."""

from datetime import date, datetime
from typing import Annotated, Literal, Self

from pydantic import ConfigDict, Field, StringConstraints, model_validator

from nexus.core.schemas import Contract

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
ClockTime = Annotated[str, StringConstraints(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]


class CoverRecordOut(Contract):
    model_config = ConfigDict(hide_input_in_errors=True)

    id: Id
    tenant_id: Id
    created_at: datetime


class CoverPeriodOut(Contract):
    timetable_slot_id: Id
    class_group_id: Id
    subject_id: Id | None
    starts_at: ClockTime
    ends_at: ClockTime

    @model_validator(mode="after")
    def valid_duration(self) -> Self:
        if self.ends_at <= self.starts_at:
            raise ValueError("endsAt must follow startsAt")
        return self


class CoverRequestOut(CoverRecordOut):
    institution_id: Id
    absent_staff_profile_id: Id
    staff_leave_request_id: Id | None
    date: date
    periods: list[CoverPeriodOut] = Field(min_length=1, max_length=12)
    status: Literal["open", "partly_covered", "covered", "cancelled"]
    updated_at: datetime

    @model_validator(mode="after")
    def unique_periods(self) -> Self:
        if len({period.timetable_slot_id for period in self.periods}) != len(self.periods):
            raise ValueError("Period timetableSlotIds must be unique")
        return self


class CoverReasonOut(Contract):
    code: Literal["free_period", "same_subject", "knows_class", "low_cover_load", "same_campus"]
    detail: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]


class CoverProposalOut(CoverRecordOut):
    cover_request_id: Id
    timetable_slot_id: Id
    proposed_staff_profile_id: Id
    ai_generated: Literal[True]
    rank: int = Field(ge=1, le=5)
    reasons: list[CoverReasonOut] = Field(min_length=1, max_length=6)
    decision: Literal["pending", "accepted", "overridden"]
    chosen_staff_profile_id: Id | None
    decided_by_staff_profile_id: Id | None
    decided_at: datetime | None


class CoverAssignmentOut(CoverRecordOut):
    cover_request_id: Id
    timetable_slot_id: Id
    cover_staff_profile_id: Id
    assigned_by_staff_profile_id: Id
    source: Literal["proposal", "manual"]
    cover_proposal_id: Id | None
    status: Literal["assigned", "done", "cancelled", "missed"]
    notified_at: datetime | None
    updated_at: datetime


class CoverFairnessRuleOut(CoverRecordOut):
    institution_id: Id
    max_covers_per_week: int = Field(ge=0, le=20)
    max_covers_per_day: int = Field(ge=0, le=6)
    protected_free_periods_per_day: int = Field(ge=0, le=4)
    exclude_staff_profile_ids: list[Id] = Field(max_length=200)
    active: bool
    effective_from: date
    updated_at: datetime


class CoverLoadOut(Contract):
    tenant_id: Id
    staff_profile_id: Id
    week_start: date
    covers: int = Field(ge=0)
    minutes: int = Field(ge=0)
