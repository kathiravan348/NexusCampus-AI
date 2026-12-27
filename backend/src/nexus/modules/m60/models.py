"""SQLAlchemy mappings for migration `0100_visitors` (M60; NEX-607).

All three tables are tenant-owned with forced RLS. `visitor_passes.denied_reason` and `gate_restrictions.note` are
sealed under `tenant_data`. `gate_log_entries` is append-only via database triggers.
"""

from datetime import date, datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base

_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)
_CK = sa.CheckConstraint


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def _ref(column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


class VisitorPass(Base):
    __tablename__ = "visitor_passes"
    __table_args__ = (
        _ref("campus_id", "campuses"),
        _ref("host_staff_profile_id", "role_profiles"),
        _ref("created_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_visitor_passes_ref_tenant"),
        sa.Index("ix_visitor_passes_tenant_expected_from", "tenant_id", "expected_from"),
        _CK(_label("visitor_name", 200), name="visitor_name_valid"),
        _CK(r"visitor_phone IS NULL OR visitor_phone ~ '^\+[1-9][0-9]{6,14}$'", name="visitor_phone_valid"),
        _CK(f"organisation IS NULL OR {_label('organisation', 100)}", name="organisation_valid"),
        _CK(
            "kind IN ('guest', 'guardian_visit', 'contractor', 'delivery', 'interviewee', 'official', 'other')",
            name="kind_valid",
        ),
        _CK(_label("purpose", 200), name="purpose_valid"),
        _CK(
            "expected_to > expected_from AND expected_to <= expected_from + interval '7 days'",
            name="expected_window_valid",
        ),
        _CK(
            "status IN ('pre_registered', 'checked_in', 'checked_out', 'cancelled', 'denied')",
            name="status_valid",
        ),
        _CK(
            "id_document_kind IS NULL OR id_document_kind IN ('national_id', 'passport', 'driving_licence', 'other')",
            name="id_document_kind_valid",
        ),
        _CK(
            "id_document_last4 IS NULL OR id_document_last4 ~ '^[A-Za-z0-9]{4}$'",
            name="id_document_last4_valid",
        ),
        _CK("(id_document_kind IS NULL) = (id_document_last4 IS NULL)", name="id_document_pair"),
        _CK(f"badge_number IS NULL OR {_label('badge_number', 20)}", name="badge_number_valid"),
        _CK(
            "photo_file_id IS NULL OR photo_file_id ~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'",
            name="photo_file_id_valid",
        ),
        _CK("(status IN ('checked_in', 'checked_out')) = (checked_in_at IS NOT NULL)", name="checked_in_iff"),
        _CK("(status = 'checked_out') = (checked_out_at IS NOT NULL)", name="checked_out_iff"),
        _CK(
            "checked_in_at IS NULL OR checked_out_at IS NULL OR checked_out_at >= checked_in_at",
            name="checked_out_order",
        ),
        _CK("(status = 'denied') = (denied_reason IS NOT NULL)", name="denied_reason_iff"),
        _CK("denied_reason IS NULL OR m87_valid_ciphertext(denied_reason)", name="denied_reason_sealed"),
        _CK("denied_at IS NULL OR status = 'denied'", name="denied_at"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
    )

    id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    campus_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    visitor_name: Mapped[str] = mapped_column(sa.String(200))
    visitor_phone: Mapped[str | None] = mapped_column(sa.String(20))
    organisation: Mapped[str | None] = mapped_column(sa.String(100))
    kind: Mapped[str] = mapped_column(sa.String(20))
    purpose: Mapped[str] = mapped_column(sa.String(200))
    host_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    expected_from: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    expected_to: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    status: Mapped[str] = mapped_column(sa.String(20))
    id_document_kind: Mapped[str | None] = mapped_column(sa.String(20))
    id_document_last4: Mapped[str | None] = mapped_column(sa.String(4))
    badge_number: Mapped[str | None] = mapped_column(sa.String(20))
    photo_file_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    checked_in_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    checked_out_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    denied_reason: Mapped[str | None] = mapped_column(sa.Text())
    #: Empty for a refusal before revision 0207 whose photo was removed later: `updated_at` moved then (D351).
    denied_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.text("now()"))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.text("now()"))


class VisitorPhoto(Base):
    """One uploaded photo of a visitor (D126, D280). `visitor_passes.photo_file_id` names the current one."""

    __tablename__ = "visitor_photos"
    __table_args__ = (
        _ref("pass_id", "visitor_passes"),
        _ref("uploaded_by_staff_profile_id", "role_profiles"),
        _CK("id ~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'", name="file_id"),
        _CK("size_bytes BETWEEN 1 AND 5242880", name="size"),
        _CK("sha256 ~ '^[a-f0-9]{64}$'", name="sha256"),
        _CK("content_type IN ('image/jpeg', 'image/png')", name="content_type"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_visitor_photos_ref_tenant"),
        sa.Index("ix_visitor_photos_tenant_pass_id", "tenant_id", "pass_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    pass_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    content_type: Mapped[str] = mapped_column(sa.Text())
    size_bytes: Mapped[int] = mapped_column(sa.Integer())
    sha256: Mapped[str] = mapped_column(sa.Text())
    object_key: Mapped[str] = mapped_column(sa.Text())
    uploaded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    removed_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))


class GateLogEntry(Base):
    __tablename__ = "gate_log_entries"
    __table_args__ = (
        _ref("campus_id", "campuses"),
        _ref("corrects_entry_id", "gate_log_entries"),
        _ref("recorded_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_gate_log_entries_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_gate_log_entries_tenant_client_id"),
        sa.UniqueConstraint("tenant_id", "corrects_entry_id", name="uq_gate_log_entries_tenant_corrects"),
        sa.Index("ix_gate_log_entries_tenant_at", "tenant_id", "at"),
        _CK("length(gate_id) BETWEEN 1 AND 128", name="gate_id_valid"),
        _CK("direction IN ('in', 'out')", name="direction_valid"),
        _CK("subject_kind IN ('visitor', 'staff', 'learner', 'vehicle')", name="subject_kind_valid"),
        _CK("(subject_kind = 'vehicle') = (subject_ref_id IS NULL)", name="subject_ref_iff"),
        _CK("subject_ref_id IS NULL OR length(subject_ref_id) BETWEEN 1 AND 128", name="subject_ref_id_valid"),
        _CK("(subject_kind = 'vehicle') = (vehicle_plate IS NOT NULL)", name="vehicle_plate_iff"),
        _CK(
            "vehicle_plate IS NULL OR vehicle_plate ~ '^[A-Z0-9][A-Z0-9 -]{1,14}$'",
            name="vehicle_plate_valid",
        ),
        _CK("method IN ('badge', 'card', 'qr', 'manual')", name="method_valid"),
        _CK("corrects_entry_id IS NULL OR corrects_entry_id <> id", name="no_self_correction"),
        _CK("device_id IS NULL OR length(device_id) BETWEEN 1 AND 128", name="device_id_valid"),
    )

    id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    campus_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    gate_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    direction: Mapped[str] = mapped_column(sa.String(8))
    subject_kind: Mapped[str] = mapped_column(sa.String(16))
    subject_ref_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    vehicle_plate: Mapped[str | None] = mapped_column(sa.String(15))
    method: Mapped[str] = mapped_column(sa.String(16))
    corrects_entry_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))


class GateRestriction(Base):
    __tablename__ = "gate_restrictions"
    __table_args__ = (
        _ref("learner_id", "learners"),
        _ref("created_by_staff_profile_id", "role_profiles"),
        _CK("kind IN ('deny_entry', 'custody_limit', 'pickup_blocked')", name="kind_valid"),
        _CK(_label("subject_name", 200), name="subject_name_valid"),
        _CK("(kind = 'deny_entry') = (learner_id IS NULL)", name="learner_id_iff"),
        _CK("m87_valid_ciphertext(note)", name="note_sealed"),
        _CK("active_to IS NULL OR active_to >= active_from", name="active_range_valid"),
    )

    id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    kind: Mapped[str] = mapped_column(sa.String(20))
    subject_name: Mapped[str] = mapped_column(sa.String(200))
    learner_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    note: Mapped[str] = mapped_column(sa.Text())
    active_from: Mapped[date] = mapped_column(sa.Date())
    active_to: Mapped[date | None] = mapped_column(sa.Date())
    created_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.text("now()"))
