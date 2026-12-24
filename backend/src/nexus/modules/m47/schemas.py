"""M47 staff-record contract models (shapes and names as the frozen `hr.ts`, NEX-439)."""

from datetime import date, datetime
from typing import Annotated, Literal, Self

from pydantic import Field, StringConstraints, model_validator
from pydantic_core import PydanticCustomError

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


class StaffMemberOut(Contract):
    """A staff profile with the person's name, for choosing and naming staff in HR (NEX-790)."""

    staff_profile_id: Id
    name: str
    institution_id: Id
    campus_id: Id | None
    effective_from: date
    effective_to: date | None
    status: Literal["active", "inactive", "suspended"]
    staff_employment_id: Id | None


class PositionIn(Contract):
    institution_id: Id
    campus_id: Id | None
    code: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$")]
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    department: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    employment_type: EmploymentType
    headcount: Annotated[int, Field(strict=True, ge=1, le=500)]


class RecordFields(Contract):
    position_id: Id | None
    employee_number: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9][A-Z0-9-]{0,31}$")]
    employment_type: EmploymentType
    start_date: date
    end_date: date | None
    probation_ends_on: date | None
    line_manager_staff_profile_id: Id | None

    @model_validator(mode="after")
    def dates(self) -> Self:
        end, probation = self.end_date, self.probation_ends_on
        if end is not None and end < self.start_date:
            raise PydanticCustomError("dates", "The end is before the start", {"path": "endDate"})
        if probation is not None and (probation < self.start_date or (end is not None and probation > end)):
            raise PydanticCustomError("dates", "Probation is outside the employment", {"path": "probationEndsOn"})
        return self


class StaffRecordIn(RecordFields):
    staff_profile_id: Id
    status: Literal["onboarding", "active"]


class StaffRecordUpdateIn(RecordFields):
    campus_id: Id | None


class PositionStatusIn(Contract):
    status: PositionStatus


class EmploymentStatusIn(Contract):
    """All three keys are required (nullable), as the mock's strict pick; the `left` rules are checked in the service
    so each failing field reports its own path."""

    status: EmploymentStatus
    left_reason: LeftReason | None
    end_date: date | None
