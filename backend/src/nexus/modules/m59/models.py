"""Tenant-owned facilities and maintenance records."""

from datetime import date, datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy import CheckConstraint
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base
from nexus.modules.m47.models import StaffRow

CATEGORIES = ("electrical", "plumbing", "carpentry", "it", "cleaning", "hvac", "civil", "other")
PRIORITIES = ("low", "normal", "high", "urgent")
BOOKING_STATUSES = ("requested", "confirmed", "rejected", "cancelled")
TICKET_STATUSES = ("open", "assigned", "in_progress", "on_hold", "resolved", "closed")
TRIAGE_DECISIONS = ("pending", "accepted", "edited", "rejected")
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)
_DECIDED_BOOKING = "status IN ('confirmed', 'rejected')"
_RESOLVED = "status IN ('resolved', 'closed')"
_EDITED = "decision = 'edited'"
_DECIDED_TRIAGE = "decision <> 'pending'"


class FacilityRow(StaffRow):
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.text("now()"))


def _ref(table: str, column: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{table}.id", f"{table}.tenant_id"])


def _trimmed(column: str) -> CheckConstraint:
    return CheckConstraint(
        f"{column} <> '' AND {column} = btrim({column}, {_WHITESPACE})",
        name=f"{column}_valid",
    )


def _enum(column: str, values: tuple[str, ...]) -> CheckConstraint:
    return CheckConstraint(f"{column} IN {values}", name=f"{column}_valid")


def _present(column: str, condition: str) -> CheckConstraint:
    return CheckConstraint(f"({column} IS NOT NULL) = ({condition})", name=f"{column}_present")


def _updated() -> CheckConstraint:
    return CheckConstraint("updated_at >= created_at", name="updated_at_valid")


class FacilityBooking(FacilityRow, Base):
    __tablename__ = "facility_bookings"
    __table_args__ = (
        _ref("rooms", "room_id"),
        _ref("people", "booked_by_person_id"),
        _ref("role_profiles", "decided_by_staff_profile_id"),
        _trimmed("purpose"),
        CheckConstraint("ends_at > starts_at AND ends_at - starts_at <= interval '14 days'", name="interval_valid"),
        CheckConstraint("attendees BETWEEN 1 AND 5000", name="attendees_valid"),
        _enum("status", BOOKING_STATUSES),
        _present("decided_by_staff_profile_id", _DECIDED_BOOKING),
        _present("decided_at", _DECIDED_BOOKING),
        _present("rejection_note", "status = 'rejected'"),
        _trimmed("rejection_note"),
        _updated(),
        sa.Index("ix_facility_bookings_booker", "tenant_id", "booked_by_person_id", "id"),
    )

    room_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    booked_by_person_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    purpose: Mapped[str] = mapped_column(sa.String(200))
    starts_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    ends_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    attendees: Mapped[int | None] = mapped_column()
    status: Mapped[str] = mapped_column(sa.String(9))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    rejection_note: Mapped[str | None] = mapped_column(sa.String(300))


class MaintenanceTicket(FacilityRow, Base):
    __tablename__ = "maintenance_tickets"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_maintenance_tickets_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_maintenance_tickets_tenant_client"),
        _ref("institutions", "institution_id"),
        _ref("rooms", "room_id"),
        _ref("assets", "asset_id"),
        _ref("people", "reported_by_person_id"),
        _ref("role_profiles", "assigned_to_staff_profile_id"),
        CheckConstraint("num_nonnulls(room_id, asset_id, location_text) >= 1", name="location_present"),
        CheckConstraint(
            "m59_ticket_location_ok(tenant_id, institution_id, room_id, asset_id)", name="location_institution_valid"
        ),
        _trimmed("location_text"),
        _enum("category", CATEGORIES),
        _enum("priority", PRIORITIES),
        _trimmed("description"),
        CheckConstraint("m59_photo_ids_ok(photo_file_ids)", name="photos_valid"),
        _enum("status", TICKET_STATUSES),
        CheckConstraint(
            "status NOT IN ('assigned', 'in_progress', 'resolved', 'closed') "
            "OR assigned_to_staff_profile_id IS NOT NULL",
            name="assignee_present",
        ),
        _present("resolved_at", _RESOLVED),
        _present("resolution_note", _RESOLVED),
        _trimmed("resolution_note"),
        CheckConstraint("resolved_at >= reported_at", name="resolved_at_valid"),
        CheckConstraint("created_at >= reported_at", name="reported_at_valid"),
        _updated(),
        sa.Index("ix_maintenance_tickets_reporter", "tenant_id", "reported_by_person_id", "id"),
    )

    client_id: Mapped[UUID] = mapped_column(sa.Uuid)
    institution_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    room_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    asset_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    location_text: Mapped[str | None] = mapped_column(sa.String(200))
    category: Mapped[str] = mapped_column(sa.String(10))
    priority: Mapped[str] = mapped_column(sa.String(6))
    description: Mapped[str] = mapped_column(sa.String(2000))
    photo_file_ids: Mapped[list[str]] = mapped_column(sa.ARRAY(sa.Text))
    reported_by_person_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    reported_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    status: Mapped[str] = mapped_column(sa.String(11))
    assigned_to_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    resolved_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    resolution_note: Mapped[str | None] = mapped_column(sa.String(500))


class MaintenancePlan(FacilityRow, Base):
    __tablename__ = "maintenance_plans"
    __table_args__ = (
        _ref("assets", "asset_id"),
        _ref("rooms", "room_id"),
        _ref("role_profiles", "assigned_to_staff_profile_id"),
        CheckConstraint("num_nonnulls(asset_id, room_id) = 1", name="target_valid"),
        _trimmed("title"),
        CheckConstraint("every_days BETWEEN 1 AND 1095", name="cadence_valid"),
        CheckConstraint("last_done_on <= next_due_on", name="due_on_valid"),
        _updated(),
    )

    asset_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    room_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    title: Mapped[str] = mapped_column(sa.String(200))
    every_days: Mapped[int] = mapped_column()
    next_due_on: Mapped[date] = mapped_column(sa.Date)
    last_done_on: Mapped[date | None] = mapped_column(sa.Date)
    assigned_to_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    active: Mapped[bool] = mapped_column()


class MaintenanceAiTriage(StaffRow, Base):
    __tablename__ = "maintenance_ai_triages"
    __table_args__ = (
        _ref("maintenance_tickets", "ticket_id"),
        _ref("role_profiles", "decided_by_staff_profile_id"),
        CheckConstraint("ai_generated", name="generated_valid"),
        _enum("suggested_category", CATEGORIES),
        _enum("suggested_priority", PRIORITIES),
        CheckConstraint("m59_reasons_ok(reasons)", name="reasons_valid"),
        _enum("decision", TRIAGE_DECISIONS),
        _enum("final_category", CATEGORIES),
        _enum("final_priority", PRIORITIES),
        _present("final_category", _EDITED),
        _present("final_priority", _EDITED),
        _present("decided_by_staff_profile_id", _DECIDED_TRIAGE),
        _present("decided_at", _DECIDED_TRIAGE),
        CheckConstraint("decided_at >= created_at", name="decided_at_valid"),
        sa.Index("ix_maintenance_ai_triages_ticket", "tenant_id", "ticket_id", "id"),
    )

    ticket_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    ai_generated: Mapped[bool] = mapped_column()
    suggested_category: Mapped[str] = mapped_column(sa.String(10))
    suggested_priority: Mapped[str] = mapped_column(sa.String(6))
    reasons: Mapped[list[str]] = mapped_column(sa.ARRAY(sa.Text))
    decision: Mapped[str] = mapped_column(sa.String(8))
    final_category: Mapped[str | None] = mapped_column(sa.String(10))
    final_priority: Mapped[str | None] = mapped_column(sa.String(6))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
