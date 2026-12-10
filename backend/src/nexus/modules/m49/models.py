"""SQLAlchemy mappings for migration 0075_staff_attendance (M49 shifts, clock events, attendance and leave; NEX-441).

Staff leave `reason` holds `v1:` ciphertext only, sealed under the tenant's `field_health` key (V-2, D175).
"""

from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base
from nexus.modules.m47.models import EMPLOYMENT_TYPES, StaffRow


def _ref(table: str, column: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{table}.id", f"{table}.tenant_id"])


def _halves(column: str, low: str = "0", high: str | None = None) -> CheckConstraint:
    bound = f" AND {column} <= {high}" if high else ""
    return CheckConstraint(f"{column} >= {low}{bound} AND {column} * 2 = trunc({column} * 2)", name=f"{column}_valid")


_UPDATED = "updated_at >= created_at"
_CLOCK = "~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'"


def _now_column() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), server_default=text("now()"))


class Shift(StaffRow, Base):
    __tablename__ = "shifts"
    __table_args__ = (
        _ref("institutions", "institution_id"),
        _ref("campuses", "campus_id"),
        UniqueConstraint("id", "tenant_id", name="uq_shifts_ref_tenant"),
        CheckConstraint("length(btrim(name)) BETWEEN 1 AND 200", name="name_valid"),
        CheckConstraint(f"starts_at {_CLOCK} AND ends_at {_CLOCK} AND starts_at <> ends_at", name="times_valid"),
        CheckConstraint("break_minutes BETWEEN 0 AND 240", name="break_valid"),
        CheckConstraint("grace_minutes BETWEEN 0 AND 60", name="grace_valid"),
        CheckConstraint("m49_weekdays_valid(weekdays)", name="weekdays_valid"),
        CheckConstraint(_UPDATED, name="updated_at_valid"),
    )
    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    campus_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    name: Mapped[str] = mapped_column(String(200))
    starts_at: Mapped[str] = mapped_column(String(5))
    ends_at: Mapped[str] = mapped_column(String(5))
    break_minutes: Mapped[int] = mapped_column(Integer())
    grace_minutes: Mapped[int] = mapped_column(Integer())
    weekdays: Mapped[list[int]] = mapped_column(ARRAY(SmallInteger()))
    updated_at: Mapped[datetime] = _now_column()


class ShiftAssignment(StaffRow, Base):
    __tablename__ = "shift_assignments"
    __table_args__ = (
        _ref("role_profiles", "staff_profile_id"),
        _ref("shifts", "shift_id"),
        CheckConstraint("effective_to IS NULL OR effective_to >= effective_from", name="dates_valid"),
        Index("ix_shift_assignments_staff", "staff_profile_id"),
    )
    staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    shift_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    effective_from: Mapped[date] = mapped_column(Date())
    effective_to: Mapped[date | None] = mapped_column(Date())


class StaffClockEvent(StaffRow, Base):
    __tablename__ = "staff_clock_events"
    __table_args__ = (
        _ref("role_profiles", "staff_profile_id"),
        _ref("role_profiles", "recorded_by_staff_profile_id"),
        UniqueConstraint("tenant_id", "client_id", name="uq_staff_clock_events_client"),
        CheckConstraint("kind IN ('in', 'out')", name="kind_valid"),
        CheckConstraint("method IN ('app', 'kiosk_qr', 'nfc', 'manual')", name="method_valid"),
        CheckConstraint("geofence IN ('inside', 'outside', 'not_checked')", name="geofence_valid"),
        CheckConstraint(
            "(method = 'manual') = (recorded_by_staff_profile_id IS NOT NULL) "
            "AND (method = 'manual') = (manual_reason IS NOT NULL)",
            name="manual_valid",
        ),
        CheckConstraint("manual_reason IS NULL OR length(btrim(manual_reason)) BETWEEN 1 AND 300", name="reason_valid"),
        Index("ix_staff_clock_events_staff", "staff_profile_id"),
    )
    client_id: Mapped[Any] = mapped_column(Uuid())
    staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(String(8))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    method: Mapped[str] = mapped_column(String(16))
    device_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    recorded_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    manual_reason: Mapped[str | None] = mapped_column(String(300))
    geofence: Mapped[str] = mapped_column(String(16))


class StaffAttendanceDay(Base):
    __tablename__ = "staff_attendance_days"
    __table_args__ = (
        _ref("role_profiles", "staff_profile_id"),
        _ref("shifts", "shift_id"),
        CheckConstraint(
            "status IN ('present', 'late', 'half_day', 'absent', 'on_leave', 'holiday', 'weekly_off')",
            name="status_valid",
        ),
        CheckConstraint("first_in_at IS NULL OR last_out_at IS NULL OR last_out_at >= first_in_at", name="times_valid"),
        CheckConstraint("worked_minutes BETWEEN 0 AND 1440", name="worked_valid"),
        CheckConstraint("late_minutes >= 0 AND (late_minutes = 0 OR status = 'late')", name="late_valid"),
    )
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), primary_key=True)
    staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    date: Mapped[date] = mapped_column(Date(), primary_key=True)
    shift_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    status: Mapped[str] = mapped_column(String(16))
    first_in_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_out_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    worked_minutes: Mapped[int] = mapped_column(Integer())
    late_minutes: Mapped[int] = mapped_column(Integer())


class LeaveType(StaffRow, Base):
    __tablename__ = "leave_types"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_leave_types_ref_tenant"),
        UniqueConstraint("tenant_id", "code", name="uq_leave_types_code"),
        CheckConstraint("code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'", name="code_valid"),
        CheckConstraint("length(btrim(name)) BETWEEN 1 AND 200", name="name_valid"),
        CheckConstraint(_UPDATED, name="updated_at_valid"),
    )
    code: Mapped[str] = mapped_column(String(32))
    name: Mapped[str] = mapped_column(String(200))
    paid: Mapped[bool] = mapped_column(Boolean())
    requires_document: Mapped[bool] = mapped_column(Boolean())
    sensitive: Mapped[bool] = mapped_column(Boolean())
    half_day_allowed: Mapped[bool] = mapped_column(Boolean())
    active: Mapped[bool] = mapped_column(Boolean())
    updated_at: Mapped[datetime] = _now_column()


class LeavePolicy(StaffRow, Base):
    __tablename__ = "leave_policies"
    __table_args__ = (
        _ref("leave_types", "leave_type_id"),
        CheckConstraint(
            f"cardinality(employment_types) >= 1 AND m29_ids_valid(employment_types, 5) "
            f"AND employment_types <@ ARRAY[{EMPLOYMENT_TYPES[1:-1]}]::varchar[]",
            name="employment_types_valid",
        ),
        CheckConstraint("accrual IN ('annual_grant', 'monthly')", name="accrual_valid"),
        _halves("days_per_year", high="365"),
        _halves("carry_forward_max", high="365"),
    )
    leave_type_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    employment_types: Mapped[list[str]] = mapped_column(ARRAY(String(16)))
    accrual: Mapped[str] = mapped_column(String(16))
    days_per_year: Mapped[Decimal] = mapped_column(Numeric(6, 1))
    carry_forward_max: Mapped[Decimal] = mapped_column(Numeric(6, 1))
    effective_from: Mapped[date] = mapped_column(Date())


class LeaveBalance(Base):
    __tablename__ = "leave_balances"
    __table_args__ = (
        _ref("role_profiles", "staff_profile_id"),
        _ref("leave_types", "leave_type_id"),
        CheckConstraint("year BETWEEN 2000 AND 2100", name="year_valid"),
        _halves("granted"),
        _halves("carried_forward"),
        _halves("taken"),
        _halves("pending"),
        CheckConstraint("available = granted + carried_forward - taken - pending", name="available_valid"),
    )
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), primary_key=True)
    staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    leave_type_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    year: Mapped[int] = mapped_column(Integer(), primary_key=True)
    granted: Mapped[Decimal] = mapped_column(Numeric(6, 1))
    carried_forward: Mapped[Decimal] = mapped_column(Numeric(6, 1))
    taken: Mapped[Decimal] = mapped_column(Numeric(6, 1))
    pending: Mapped[Decimal] = mapped_column(Numeric(6, 1))
    available: Mapped[Decimal] = mapped_column(Numeric(7, 1))


class StaffLeaveRequest(StaffRow, Base):
    __tablename__ = "staff_leave_requests"
    __table_args__ = (
        _ref("role_profiles", "staff_profile_id"),
        _ref("role_profiles", "decided_by_staff_profile_id"),
        _ref("leave_types", "leave_type_id"),
        CheckConstraint('"to" >= "from"', name="dates_valid"),
        CheckConstraint("half_day IN ('none', 'first_half', 'second_half')", name="half_day_valid"),
        CheckConstraint('half_day = \'none\' OR "from" = "to"', name="half_day_one_date"),
        _halves("days", low="0.5", high="365"),
        CheckConstraint("reason IS NULL OR reason LIKE 'v1:%'", name="reason_sealed"),
        CheckConstraint("document IS NULL OR jsonb_typeof(document) = 'object'", name="document_valid"),
        CheckConstraint("status IN ('pending', 'approved', 'rejected', 'cancelled')", name="status_valid"),
        CheckConstraint(
            "(status IN ('approved', 'rejected')) = (decided_by_staff_profile_id IS NOT NULL) "
            "AND (status IN ('approved', 'rejected')) = (decided_at IS NOT NULL)",
            name="decided_valid",
        ),
        CheckConstraint("decision_note IS NULL OR length(decision_note) <= 500", name="decision_note_valid"),
        CheckConstraint(
            "status <> 'rejected' OR length(btrim(coalesce(decision_note, ''))) > 0", name="rejection_note"
        ),
        CheckConstraint(_UPDATED, name="updated_at_valid"),
        Index("ix_staff_leave_requests_staff", "staff_profile_id"),
    )
    staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    leave_type_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    from_: Mapped[date] = mapped_column("from", Date())
    to: Mapped[date] = mapped_column(Date())
    half_day: Mapped[str] = mapped_column(String(16))
    days: Mapped[Decimal] = mapped_column(Numeric(6, 1))
    reason: Mapped[str | None] = mapped_column(String())
    cover_needed: Mapped[bool] = mapped_column(Boolean())
    document: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    status: Mapped[str] = mapped_column(String(16))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decision_note: Mapped[str | None] = mapped_column(String(500))
    updated_at: Mapped[datetime] = _now_column()
