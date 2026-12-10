"""M49 contract models (shapes and names as the frozen `staff-attendance.ts`, NEX-441)."""

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import Field

from nexus.core.schemas import Contract

EmploymentType = Literal["permanent", "fixed_term", "part_time", "visiting", "contract"]


class ShiftOut(Contract):
    id: str
    tenant_id: str
    institution_id: str
    campus_id: str | None
    name: str
    starts_at: str
    ends_at: str
    break_minutes: int
    grace_minutes: int
    weekdays: list[int]
    created_at: datetime
    updated_at: datetime


class ShiftAssignmentOut(Contract):
    id: str
    tenant_id: str
    staff_profile_id: str
    shift_id: str
    effective_from: date
    effective_to: date | None


class StaffClockEventOut(Contract):
    id: str
    tenant_id: str
    client_id: UUID
    staff_profile_id: str
    kind: Literal["in", "out"]
    at: datetime
    method: Literal["app", "kiosk_qr", "nfc", "manual"]
    device_id: str | None
    recorded_by_staff_profile_id: str | None
    manual_reason: str | None
    geofence: Literal["inside", "outside", "not_checked"]
    created_at: datetime


class StaffAttendanceDayOut(Contract):
    tenant_id: str
    staff_profile_id: str
    date: date
    shift_id: str | None
    status: Literal["present", "late", "half_day", "absent", "on_leave", "holiday", "weekly_off"]
    first_in_at: datetime | None
    last_out_at: datetime | None
    worked_minutes: int
    late_minutes: int


class LeaveTypeOut(Contract):
    id: str
    tenant_id: str
    code: str
    name: str
    paid: bool
    requires_document: bool
    sensitive: bool
    half_day_allowed: bool
    active: bool
    created_at: datetime
    updated_at: datetime


class LeavePolicyOut(Contract):
    id: str
    tenant_id: str
    leave_type_id: str
    employment_types: list[EmploymentType]
    accrual: Literal["annual_grant", "monthly"]
    days_per_year: float
    carry_forward_max: float
    effective_from: date


class LeaveBalanceOut(Contract):
    tenant_id: str
    staff_profile_id: str
    leave_type_id: str
    year: int
    granted: float
    carried_forward: float
    taken: float
    pending: float
    available: float


class LeaveDocumentOut(Contract):
    file_name: str
    size_bytes: int
    sha256: str


class StaffLeaveRequestOut(Contract):
    id: str
    tenant_id: str
    staff_profile_id: str
    leave_type_id: str
    from_: date = Field(alias="from")
    to: date
    half_day: Literal["none", "first_half", "second_half"]
    reason: str | None
    cover_needed: bool
    days: float
    document: LeaveDocumentOut | None
    status: Literal["pending", "approved", "rejected", "cancelled"]
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    decision_note: str | None
    created_at: datetime
    updated_at: datetime
