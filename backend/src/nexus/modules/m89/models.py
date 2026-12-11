"""Tenant-owned laboratory safety and practical sign-off records."""

from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base
from nexus.modules.m47.models import StaffRow

_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _ref(table: str, column: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{table}.id", f"{table}.tenant_id"])


def _trimmed(column: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(
        f"{column} <> '' AND {column} = btrim({column}, {_WHITESPACE})",
        name=f"{column}_valid",
    )


class LabSafetyLogEntry(StaffRow, Base):
    __tablename__ = "lab_safety_log_entries"
    __table_args__ = (
        _ref("institutions", "institution_id"),
        _ref("rooms", "room_id"),
        _ref("stock_items", "stock_item_id"),
        _ref("role_profiles", "logged_by_staff_profile_id"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_lab_safety_log_entries_tenant_client"),
        sa.CheckConstraint(
            "kind IN ('chemical_use', 'chemical_disposal', 'spill', 'incident', 'inspection')",
            name="kind_valid",
        ),
        sa.CheckConstraint("unit IN ('ml', 'l', 'g', 'kg', 'each')", name="unit_valid"),
        sa.CheckConstraint(
            "kind NOT IN ('chemical_use', 'chemical_disposal') OR stock_item_id IS NOT NULL",
            name="chemical_stock_required",
        ),
        sa.CheckConstraint("(quantity IS NOT NULL) = (stock_item_id IS NOT NULL)", name="quantity_present"),
        sa.CheckConstraint("(unit IS NOT NULL) = (quantity IS NOT NULL)", name="unit_present"),
        sa.CheckConstraint("quantity > 0 AND quantity <= 100000", name="quantity_valid"),
        sa.CheckConstraint("kind NOT IN ('spill', 'incident') OR note IS NOT NULL", name="incident_note_required"),
        _trimmed("note"),
        sa.CheckConstraint("created_at >= occurred_at", name="occurred_at_valid"),
    )

    client_id: Mapped[UUID] = mapped_column(sa.Uuid)
    institution_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    room_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(sa.String(17))
    stock_item_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    quantity: Mapped[float | None] = mapped_column(sa.Double)
    unit: Mapped[str | None] = mapped_column(sa.String(4))
    note: Mapped[str | None] = mapped_column(sa.String(1000))
    logged_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    occurred_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class LabRiskCheck(StaffRow, Base):
    __tablename__ = "lab_risk_checks"
    __table_args__ = (
        _ref("rooms", "room_id"),
        _ref("role_profiles", "checked_by_staff_profile_id"),
        _trimmed("session_label"),
        _trimmed("block_note"),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(items) = 'array' THEN jsonb_array_length(items) BETWEEN 1 AND 30 ELSE false END",
            name="items_size_valid",
        ),
        sa.CheckConstraint("outcome IN ('cleared', 'blocked')", name="outcome_valid"),
        sa.CheckConstraint("(block_note IS NOT NULL) = (outcome = 'blocked')", name="block_note_present"),
        sa.CheckConstraint(
            """(outcome = 'blocked') = jsonb_path_exists(items, '$[*] ? (@.result == "fail")')""",
            name="failed_item_outcome",
        ),
        sa.CheckConstraint("created_at >= checked_at", name="checked_at_valid"),
        sa.Index("ix_lab_risk_checks_room", "tenant_id", "room_id", "id"),
    )

    room_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    session_label: Mapped[str] = mapped_column(sa.String(200))
    items: Mapped[list[dict[str, str]]] = mapped_column(JSONB)
    outcome: Mapped[str] = mapped_column(sa.String(7))
    checked_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    checked_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    block_note: Mapped[str | None] = mapped_column(sa.String(500))


class EquipmentCalibration(StaffRow, Base):
    __tablename__ = "equipment_calibrations"
    __table_args__ = (
        _ref("assets", "asset_id"),
        _ref("role_profiles", "recorded_by_staff_profile_id"),
        _trimmed("performed_by"),
        _trimmed("note"),
        sa.CheckConstraint("kind IN ('calibration', 'maintenance_certificate', 'safety_test')", name="kind_valid"),
        sa.CheckConstraint("result IN ('pass', 'fail', 'adjusted')", name="result_valid"),
        sa.CheckConstraint("valid_until > performed_on", name="valid_until_valid"),
        sa.CheckConstraint("result <> 'fail' OR note IS NOT NULL", name="failure_note_required"),
        sa.CheckConstraint(
            r"certificate_file_id <> '' AND certificate_file_id !~ '[/@:\\]'", name="certificate_file_id_valid"
        ),
        sa.CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        sa.Index("ix_equipment_calibrations_asset", "tenant_id", "asset_id", "id"),
    )

    asset_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(sa.String(23))
    performed_on: Mapped[date] = mapped_column(sa.Date)
    valid_until: Mapped[date | None] = mapped_column(sa.Date)
    result: Mapped[str] = mapped_column(sa.String(8))
    performed_by: Mapped[str] = mapped_column(sa.String(200))
    certificate_file_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    note: Mapped[str | None] = mapped_column(sa.String(500))
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.text("now()"))


class PracticalCompetency(StaffRow, Base):
    __tablename__ = "practical_competencies"
    __table_args__ = (
        _ref("institutions", "institution_id"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_practical_competencies_ref_tenant"),
        sa.CheckConstraint("code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'", name="code_valid"),
        _trimmed("title"),
        sa.CheckConstraint("kind IN ('practical', 'clinical', 'flight')", name="kind_valid"),
        sa.CheckConstraint("required_signoffs BETWEEN 1 AND 50", name="signoffs_valid"),
        sa.CheckConstraint("required_hours > 0 AND required_hours <= 5000", name="hours_valid"),
        sa.CheckConstraint("kind <> 'flight' OR required_hours IS NOT NULL", name="flight_hours_required"),
        sa.CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
    )

    institution_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    code: Mapped[str] = mapped_column(sa.String(32))
    title: Mapped[str] = mapped_column(sa.String(200))
    kind: Mapped[str] = mapped_column(sa.String(9))
    required_signoffs: Mapped[int] = mapped_column(sa.Integer)
    required_hours: Mapped[Decimal | None] = mapped_column(sa.Numeric(6, 1))
    active: Mapped[bool] = mapped_column(sa.Boolean)
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.text("now()"))


class PracticalLogEntry(StaffRow, Base):
    __tablename__ = "practical_log_entries"
    __table_args__ = (
        _ref("practical_competencies", "competency_id"),
        _ref("learners", "learner_id"),
        _ref("assets", "asset_id"),
        _ref("role_profiles", "supervisor_staff_profile_id"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_practical_log_entries_tenant_client"),
        sa.CheckConstraint("status IN ('submitted', 'signed_off', 'rejected')", name="status_valid"),
        sa.CheckConstraint("ended_at > started_at", name="end_after_start"),
        sa.CheckConstraint("ended_at - started_at <= interval '24 hours'", name="duration_valid"),
        sa.CheckConstraint("(decided_at IS NOT NULL) = (status <> 'submitted')", name="decision_time_present"),
        sa.CheckConstraint("decided_at >= ended_at", name="decision_time_valid"),
        sa.CheckConstraint("(rejection_note IS NOT NULL) = (status = 'rejected')", name="rejection_note_present"),
        sa.CheckConstraint("created_at >= ended_at", name="created_at_valid"),
        sa.CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        _trimmed("note"),
        _trimmed("rejection_note"),
        sa.CheckConstraint("public.m89_evidence_ids_valid(evidence_file_ids)", name="evidence_ids_valid"),
        sa.Index("ix_practical_log_entries_learner", "tenant_id", "learner_id", "id"),
    )

    client_id: Mapped[UUID] = mapped_column(sa.Uuid)
    competency_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    learner_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    started_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    ended_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    asset_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    supervisor_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    note: Mapped[str | None] = mapped_column(sa.String(500))
    evidence_file_ids: Mapped[list[str]] = mapped_column(ARRAY(sa.Text))
    status: Mapped[str] = mapped_column(sa.String(10))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    rejection_note: Mapped[str | None] = mapped_column(sa.String(500))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.text("now()"))
