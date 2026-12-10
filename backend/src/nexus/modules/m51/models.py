"""Tenant-owned substitute and cover records (NEX-445)."""

from datetime import date as CalendarDate
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base
from nexus.modules.m47.models import StaffRow
from nexus.modules.m49.models import StaffLeaveRequest

# PostgreSQL requires a unique target for the composite M51 reference to the M49 table.
Index("uq_staff_leave_requests_ref_tenant", StaffLeaveRequest.id, StaffLeaveRequest.tenant_id, unique=True)

COUNTED_STATUSES = ("assigned", "done")


class CoverRow(StaffRow):
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


def _ref(table: str, column: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{table}.id", f"{table}.tenant_id"])


def _updated() -> CheckConstraint:
    return CheckConstraint("updated_at >= created_at", name="updated_at_valid")


class CoverRequest(CoverRow, Base):
    __tablename__ = "cover_requests"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_cover_requests_ref_tenant"),
        _ref("institutions", "institution_id"),
        _ref("role_profiles", "absent_staff_profile_id"),
        _ref("staff_leave_requests", "staff_leave_request_id"),
        CheckConstraint("status IN ('open', 'partly_covered', 'covered', 'cancelled')", name="status_valid"),
        CheckConstraint("m51_periods_valid(periods)", name="periods_valid"),
        _updated(),
        Index("ix_cover_requests_date", "tenant_id", "date"),
    )
    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    absent_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    staff_leave_request_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    date: Mapped[CalendarDate] = mapped_column(Date())
    periods: Mapped[list[dict[str, str | None]]] = mapped_column(JSONB())
    status: Mapped[str] = mapped_column(String(16))


class CoverProposal(CoverRow, Base):
    __tablename__ = "cover_proposals"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_cover_proposals_ref_tenant"),
        _ref("cover_requests", "cover_request_id"),
        _ref("timetable_slots", "timetable_slot_id"),
        _ref("role_profiles", "proposed_staff_profile_id"),
        _ref("role_profiles", "chosen_staff_profile_id"),
        _ref("role_profiles", "decided_by_staff_profile_id"),
        CheckConstraint("ai_generated", name="ai_generated_valid"),
        CheckConstraint("rank BETWEEN 1 AND 5", name="rank_valid"),
        CheckConstraint("m51_reasons_valid(reasons)", name="reasons_valid"),
        CheckConstraint("decision IN ('pending', 'accepted', 'overridden')", name="decision_valid"),
        CheckConstraint("(decision = 'overridden') = (chosen_staff_profile_id IS NOT NULL)", name="chosen_valid"),
        CheckConstraint("(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)", name="decider_valid"),
        CheckConstraint(
            "(decision <> 'pending') = (decided_at IS NOT NULL) AND (decided_at IS NULL OR decided_at >= created_at)",
            name="decided_at_valid",
        ),
        _updated(),
        Index("ix_cover_proposals_request", "cover_request_id"),
    )
    cover_request_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    timetable_slot_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    proposed_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    ai_generated: Mapped[bool] = mapped_column(Boolean())
    rank: Mapped[int] = mapped_column(Integer())
    reasons: Mapped[list[dict[str, str]]] = mapped_column(JSONB())
    decision: Mapped[str] = mapped_column(String(16))
    chosen_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CoverAssignment(CoverRow, Base):
    __tablename__ = "cover_assignments"
    __table_args__ = (
        _ref("cover_requests", "cover_request_id"),
        _ref("timetable_slots", "timetable_slot_id"),
        _ref("role_profiles", "cover_staff_profile_id"),
        _ref("role_profiles", "assigned_by_staff_profile_id"),
        _ref("cover_proposals", "cover_proposal_id"),
        CheckConstraint("source IN ('proposal', 'manual')", name="source_valid"),
        CheckConstraint("(source = 'proposal') = (cover_proposal_id IS NOT NULL)", name="proposal_valid"),
        CheckConstraint("status IN ('assigned', 'done', 'cancelled', 'missed')", name="status_valid"),
        _updated(),
        Index("ix_cover_assignments_request", "cover_request_id"),
        Index(
            "uq_cover_assignments_active_slot",
            "cover_request_id",
            "timetable_slot_id",
            unique=True,
            postgresql_where=text("status IN ('assigned', 'done')"),
        ),
    )
    cover_request_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    timetable_slot_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    cover_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    assigned_by_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    source: Mapped[str] = mapped_column(String(16))
    cover_proposal_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    status: Mapped[str] = mapped_column(String(16))
    notified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CoverFairnessRule(CoverRow, Base):
    __tablename__ = "cover_fairness_rules"
    __table_args__ = (
        _ref("institutions", "institution_id"),
        CheckConstraint("max_covers_per_week BETWEEN 0 AND 20", name="week_limit_valid"),
        CheckConstraint(
            "max_covers_per_day BETWEEN 0 AND 6 AND max_covers_per_day <= max_covers_per_week",
            name="day_limit_valid",
        ),
        CheckConstraint("protected_free_periods_per_day BETWEEN 0 AND 4", name="free_periods_valid"),
        CheckConstraint(
            "m29_ids_valid(CAST(exclude_staff_profile_ids AS varchar[]), 200) AND "
            "CAST(CAST(exclude_staff_profile_ids AS varchar(128)[]) AS text[]) = exclude_staff_profile_ids",
            name="exclude_ids_valid",
        ),
        _updated(),
        Index(
            "uq_cover_fairness_rules_active_institution",
            "institution_id",
            unique=True,
            postgresql_where=text("active"),
        ),
    )
    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    max_covers_per_week: Mapped[int] = mapped_column(Integer())
    max_covers_per_day: Mapped[int] = mapped_column(Integer())
    protected_free_periods_per_day: Mapped[int] = mapped_column(Integer())
    exclude_staff_profile_ids: Mapped[list[str]] = mapped_column(ARRAY(Text()))
    active: Mapped[bool] = mapped_column(Boolean())
    effective_from: Mapped[CalendarDate] = mapped_column(Date())
