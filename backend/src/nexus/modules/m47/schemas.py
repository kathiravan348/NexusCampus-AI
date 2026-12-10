"""M47 staff-record contract models (shapes and names as the frozen `hr.ts`, NEX-439)."""

from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import StringConstraints

from nexus.core.schemas import Contract

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
EmploymentType = Literal["permanent", "fixed_term", "part_time", "visiting", "contract"]
PositionStatus = Literal["open", "frozen", "closed"]
EmploymentStatus = Literal["onboarding", "active", "on_notice", "left"]
LeftReason = Literal["resigned", "retired", "contract_end", "dismissed", "other"]
OnboardingKind = Literal["document", "account", "training", "equipment", "induction", "other"]


class PositionOut(Contract):
    id: Id
    tenant_id: Id
    institution_id: Id
    campus_id: Id | None
    code: str
    title: str
    department: str
    employment_type: EmploymentType
    headcount: int
    filled_count: int
    status: PositionStatus
    created_at: datetime
    updated_at: datetime


class StaffEmploymentOut(Contract):
    id: Id
    tenant_id: Id
    staff_profile_id: Id
    position_id: Id | None
    employee_number: str
    employment_type: EmploymentType
    start_date: date
    end_date: date | None
    probation_ends_on: date | None
    status: EmploymentStatus
    left_reason: LeftReason | None
    line_manager_staff_profile_id: Id | None
    bank_account_last4: str | None
    tax_id_last4: str | None
    created_at: datetime
    updated_at: datetime


class OnboardingTaskOut(Contract):
    id: Id
    tenant_id: Id
    staff_employment_id: Id
    title: str
    kind: OnboardingKind
    owner_staff_profile_id: Id | None
    due_on: date | None
    done_at: datetime | None
    done_by_staff_profile_id: Id | None
    created_at: datetime


class PositionStatusIn(Contract):
    status: PositionStatus


class EmploymentStatusIn(Contract):
    """All three keys are required (nullable), as the mock's strict pick; the `left` rules are checked in the service
    so each failing field reports its own path."""

    status: EmploymentStatus
    left_reason: LeftReason | None
    end_date: date | None
