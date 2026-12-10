"""SQLAlchemy mappings for migration 0073_staff_records (M47 positions, employment, onboarding; NEX-439).

Only the last 4 digits of a bank account or tax ID are stored; full numbers never reach these tables (D140 rule 3).
"""

from datetime import date, datetime

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base, id_column

EMPLOYMENT_TYPES = "('permanent', 'fixed_term', 'part_time', 'visiting', 'contract')"
_CODE = "code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'"


def _staff_fk(column: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"])


class StaffRow:
    id: Mapped[str] = id_column(primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class Position(StaffRow, Base):
    __tablename__ = "positions"
    __table_args__ = (
        ForeignKeyConstraint(["institution_id", "tenant_id"], ["institutions.id", "institutions.tenant_id"]),
        ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        UniqueConstraint("id", "tenant_id", name="uq_positions_ref_tenant"),
        UniqueConstraint("institution_id", "code", name="uq_positions_institution_code"),
        CheckConstraint(_CODE, name="code_valid"),
        CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name="title_valid"),
        CheckConstraint("length(btrim(department)) BETWEEN 1 AND 100", name="department_valid"),
        CheckConstraint(f"employment_type IN {EMPLOYMENT_TYPES}", name="employment_type_valid"),
        CheckConstraint("headcount BETWEEN 1 AND 500", name="headcount_valid"),
        CheckConstraint("filled_count BETWEEN 0 AND headcount", name="filled_count_valid"),
        CheckConstraint("status IN ('open', 'frozen', 'closed')", name="status_valid"),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
    )
    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    campus_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    code: Mapped[str] = mapped_column(String(32))
    title: Mapped[str] = mapped_column(String(200))
    department: Mapped[str] = mapped_column(String(100))
    employment_type: Mapped[str] = mapped_column(String(16))
    headcount: Mapped[int] = mapped_column(Integer())
    filled_count: Mapped[int] = mapped_column(Integer())
    status: Mapped[str] = mapped_column(String(16))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class StaffEmployment(StaffRow, Base):
    __tablename__ = "staff_employments"
    __table_args__ = (
        _staff_fk("staff_profile_id"),
        _staff_fk("line_manager_staff_profile_id"),
        ForeignKeyConstraint(["position_id", "tenant_id"], ["positions.id", "positions.tenant_id"]),
        UniqueConstraint("id", "tenant_id", name="uq_staff_employments_ref_tenant"),
        UniqueConstraint("tenant_id", "employee_number", name="uq_staff_employments_employee_number"),
        UniqueConstraint("staff_profile_id", name="uq_staff_employments_staff_profile_id"),
        CheckConstraint("employee_number ~ '^[A-Z0-9][A-Z0-9-]{0,31}$'", name="employee_number_valid"),
        CheckConstraint(f"employment_type IN {EMPLOYMENT_TYPES}", name="employment_type_valid"),
        CheckConstraint("status IN ('onboarding', 'active', 'on_notice', 'left')", name="status_valid"),
        CheckConstraint(
            "left_reason IN ('resigned', 'retired', 'contract_end', 'dismissed', 'other')", name="left_reason_valid"
        ),
        CheckConstraint("(status = 'left') = (left_reason IS NOT NULL)", name="left_reason_iff_left"),
        CheckConstraint("status <> 'left' OR end_date IS NOT NULL", name="left_end_date"),
        CheckConstraint("end_date IS NULL OR end_date >= start_date", name="end_date_valid"),
        CheckConstraint(
            "probation_ends_on IS NULL OR (probation_ends_on >= start_date "
            "AND (end_date IS NULL OR probation_ends_on <= end_date))",
            name="probation_valid",
        ),
        CheckConstraint(
            "line_manager_staff_profile_id IS NULL OR line_manager_staff_profile_id <> staff_profile_id",
            name="line_manager_valid",
        ),
        CheckConstraint("bank_account_last4 ~ '^[0-9]{4}$'", name="bank_account_last4_valid"),
        CheckConstraint("tax_id_last4 ~ '^[0-9]{4}$'", name="tax_id_last4_valid"),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
    )
    staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    position_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    employee_number: Mapped[str] = mapped_column(String(32))
    employment_type: Mapped[str] = mapped_column(String(16))
    start_date: Mapped[date] = mapped_column(Date())
    end_date: Mapped[date | None] = mapped_column(Date())
    probation_ends_on: Mapped[date | None] = mapped_column(Date())
    status: Mapped[str] = mapped_column(String(16))
    left_reason: Mapped[str | None] = mapped_column(String(16))
    line_manager_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    bank_account_last4: Mapped[str | None] = mapped_column(String(4))
    tax_id_last4: Mapped[str | None] = mapped_column(String(4))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class OnboardingTask(StaffRow, Base):
    __tablename__ = "onboarding_tasks"
    __table_args__ = (
        ForeignKeyConstraint(
            ["staff_employment_id", "tenant_id"], ["staff_employments.id", "staff_employments.tenant_id"]
        ),
        _staff_fk("owner_staff_profile_id"),
        _staff_fk("done_by_staff_profile_id"),
        CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name="title_valid"),
        CheckConstraint(
            "kind IN ('document', 'account', 'training', 'equipment', 'induction', 'other')", name="kind_valid"
        ),
        CheckConstraint("(done_at IS NULL) = (done_by_staff_profile_id IS NULL)", name="done_pair_valid"),
        CheckConstraint("done_at IS NULL OR done_at >= created_at", name="done_at_valid"),
        Index("ix_onboarding_tasks_employment", "staff_employment_id"),
    )
    staff_employment_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    title: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(16))
    owner_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    due_on: Mapped[date | None] = mapped_column(Date())
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    done_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
