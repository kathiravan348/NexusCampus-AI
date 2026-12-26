"""M66 trip mappings."""

from datetime import datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label


class Trip(Base):
    __tablename__ = "trips"
    __table_args__ = (
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["leader_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trips_ref_tenant"),
        sa.CheckConstraint("current_version >= 1", name="rule_1"),
        sa.CheckConstraint(
            "status IN ('planning','open_for_consent','confirmed','running','completed','cancelled')",
            name="rule_2",
        ),
        sa.CheckConstraint("updated_at >= created_at", name="rule_3"),
        sa.CheckConstraint(_label("title", 200), name="rule_4"),
        sa.CheckConstraint(
            "occasion_kind IN ('trip','event','match','exam','camp','industrial_visit')",
            name="occasion_kind",
        ),
        sa.CheckConstraint(
            "(occasion_kind IN ('event','match','exam')) = (source_ref_id IS NOT NULL)",
            name="occasion_source",
        ),
        sa.Index("ix_trips_tenant_updated_at", "tenant_id", "updated_at"),
        sa.Index(
            "ix_trips_tenant_occasion_source",
            "tenant_id",
            "occasion_kind",
            "source_ref_id",
            postgresql_where=sa.text("source_ref_id IS NOT NULL"),
        ),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    campus_id: Mapped[str] = mapped_column(sa.String(128))
    title: Mapped[str] = mapped_column(sa.Text())
    leader_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    current_version: Mapped[int] = mapped_column(sa.Integer())
    status: Mapped[str] = mapped_column(sa.Text())
    occasion_kind: Mapped[str] = mapped_column(sa.String(24), server_default=sa.text("'trip'"))
    source_ref_id: Mapped[str | None] = mapped_column(sa.String(128))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class TripStaff(Base):
    __tablename__ = "trip_staff"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(["staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "trip_id", "staff_profile_id", name="uq_trip_staff_1"),
        sa.CheckConstraint("position BETWEEN 0 AND 19", name="rule_1"),
        sa.Index("ix_trip_staff_tenant_trip_id", "tenant_id", "trip_id"),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True)
    trip_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    position: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    staff_profile_id: Mapped[str] = mapped_column(sa.String(128))


class TripLearner(Base):
    __tablename__ = "trip_learners"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "trip_id", "learner_id", name="uq_trip_learners_1"),
        sa.CheckConstraint("position BETWEEN 0 AND 499", name="rule_1"),
        sa.Index("ix_trip_learners_tenant_learner_id", "tenant_id", "learner_id"),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True)
    trip_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    position: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    learner_id: Mapped[str] = mapped_column(sa.String(128))


class TripVersion(Base):
    __tablename__ = "trip_versions"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_versions_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "trip_id", "version", name="uq_trip_versions_1"),
        sa.CheckConstraint("version >= 1", name="rule_1"),
        sa.CheckConstraint("returns_at > departs_at", name="rule_2"),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(itinerary) = 'array' THEN jsonb_array_length(itinerary) BETWEEN 1 "
            "AND 30 ELSE false END",
            name="rule_3",
        ),
        sa.CheckConstraint("cost_per_learner BETWEEN 0 AND 9007199254740991", name="rule_4"),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name="rule_5"),
        sa.CheckConstraint("(version > 1) = (change_summary IS NOT NULL)", name="rule_6"),
        sa.CheckConstraint(_label("destination", 200), name="rule_7"),
        sa.CheckConstraint(_label("change_summary", 300), name="rule_8"),
        sa.Index("ix_trip_versions_tenant_trip_id", "tenant_id", "trip_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    version: Mapped[int] = mapped_column(sa.Integer())
    departs_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    returns_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    destination: Mapped[str] = mapped_column(sa.Text())
    itinerary: Mapped[list[dict[str, object]]] = mapped_column(JSONB())
    overnight: Mapped[bool] = mapped_column(sa.Boolean())
    cost_per_learner: Mapped[int] = mapped_column(sa.BigInteger())
    currency: Mapped[str] = mapped_column(sa.Text())
    change_summary: Mapped[str | None] = mapped_column(sa.Text())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class TripAiDraft(Base):
    __tablename__ = "trip_ai_drafts"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_version_id", "tenant_id"], ["trip_versions.id", "trip_versions.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_ai_drafts_ref_tenant"),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(hazards) = 'array' THEN jsonb_array_length(hazards) BETWEEN 1 AND 40 "
            "ELSE false END",
            name="rule_1",
        ),
        sa.CheckConstraint("cardinality(reasons) BETWEEN 1 AND 5 AND m53_valid_reasons(reasons)", name="rule_2"),
        sa.CheckConstraint("decision IN ('pending','accepted','edited','rejected')", name="rule_3"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)", name="rule_4"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_at IS NOT NULL)", name="rule_5"),
        sa.CheckConstraint("decided_at >= created_at", name="rule_6"),
        sa.Index("ix_trip_ai_drafts_tenant_trip_version_id", "tenant_id", "trip_version_id"),
        sa.Index("ix_trip_ai_drafts_tenant_created_at", "tenant_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_version_id: Mapped[str] = mapped_column(sa.String(128))
    hazards: Mapped[list[dict[str, object]]] = mapped_column(JSONB())
    reasons: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    decision: Mapped[str] = mapped_column(sa.Text())
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class RiskAssessment(Base):
    __tablename__ = "risk_assessments"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_version_id", "tenant_id"], ["trip_versions.id", "trip_versions.tenant_id"]),
        sa.ForeignKeyConstraint(["ai_draft_id", "tenant_id"], ["trip_ai_drafts.id", "trip_ai_drafts.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["approved_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_risk_assessments_ref_tenant"),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(hazards) = 'array' THEN jsonb_array_length(hazards) BETWEEN 1 AND 40 "
            "ELSE false END",
            name="rule_1",
        ),
        sa.CheckConstraint("(approved_by_staff_profile_id IS NULL) = (approved_at IS NULL)", name="rule_2"),
        sa.Index("ix_risk_assessments_tenant_trip_version_id", "tenant_id", "trip_version_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_version_id: Mapped[str] = mapped_column(sa.String(128))
    hazards: Mapped[list[dict[str, object]]] = mapped_column(JSONB())
    ai_draft_id: Mapped[str | None] = mapped_column(sa.String(128))
    approved_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    approved_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class TripConsentFile(Base):
    __tablename__ = "trip_consent_files"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["uploaded_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_consent_files_ref_tenant"),
        sa.CheckConstraint("id ~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'", name="file_id"),
        sa.CheckConstraint("content_type IN ('application/pdf','image/jpeg','image/png')", name="rule_1"),
        sa.CheckConstraint("size_bytes BETWEEN 1 AND 10485760", name="rule_2"),
        sa.CheckConstraint("sha256 COLLATE \"C\" ~ '^[a-f0-9]{64}$'", name="rule_3"),
        sa.Index("ix_trip_consent_files_tenant_trip_id", "tenant_id", "trip_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    content_type: Mapped[str] = mapped_column(sa.Text())
    size_bytes: Mapped[int] = mapped_column(sa.Integer())
    sha256: Mapped[str] = mapped_column(sa.Text())
    object_key: Mapped[str] = mapped_column(sa.Text())
    uploaded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    expires_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class TripConsent(Base):
    __tablename__ = "trip_consents"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["paper_file_id", "tenant_id"], ["trip_consent_files.id", "trip_consent_files.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_consents_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "paper_file_id", name="uq_trip_consents_1"),
        sa.CheckConstraint("trip_version >= 1", name="rule_1"),
        sa.CheckConstraint("decision IN ('given','refused','withdrawn')", name="rule_2"),
        sa.CheckConstraint("signature_method IN ('portal_click','otp','paper_scan')", name="rule_3"),
        sa.CheckConstraint("(signature_method = 'paper_scan') = (paper_file_id IS NOT NULL)", name="rule_4"),
        sa.Index("ix_trip_consents_tenant_trip_id", "tenant_id", "trip_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    guardian_person_id: Mapped[str] = mapped_column(sa.String(128))
    decision: Mapped[str] = mapped_column(sa.Text())
    medical_note_shared: Mapped[bool] = mapped_column(sa.Boolean())
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    signature_method: Mapped[str] = mapped_column(sa.Text())
    paper_file_id: Mapped[str | None] = mapped_column(sa.String(128))


class TripPayment(Base):
    __tablename__ = "trip_payments"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["wallet_entry_id", "tenant_id"], ["wallet_entries.id", "wallet_entries.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["waived_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_payments_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "trip_id", "learner_id", name="uq_trip_payments_1"),
        sa.UniqueConstraint("tenant_id", "wallet_entry_id", name="uq_trip_payments_2"),
        sa.CheckConstraint("amount BETWEEN 1 AND 9007199254740991", name="rule_1"),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name="rule_2"),
        sa.CheckConstraint("method IN ('wallet','online','waived')", name="rule_3"),
        sa.CheckConstraint("(method = 'wallet') = (wallet_entry_id IS NOT NULL)", name="rule_4"),
        sa.CheckConstraint("(method = 'online') = (provider_reference IS NOT NULL)", name="rule_5"),
        sa.CheckConstraint("(method = 'waived') = (waived_by_staff_profile_id IS NOT NULL)", name="rule_6"),
        sa.CheckConstraint(_label("provider_reference", 100), name="rule_7"),
        sa.Index("ix_trip_payments_tenant_trip_id", "tenant_id", "trip_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    amount: Mapped[int] = mapped_column(sa.BigInteger())
    currency: Mapped[str] = mapped_column(sa.Text())
    method: Mapped[str] = mapped_column(sa.Text())
    wallet_entry_id: Mapped[str | None] = mapped_column(sa.String(128))
    provider_reference: Mapped[str | None] = mapped_column(sa.Text())
    waived_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class TripRefund(Base):
    __tablename__ = "trip_refunds"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(["trip_payment_id", "tenant_id"], ["trip_payments.id", "trip_payments.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["wallet_entry_id", "tenant_id"], ["wallet_entries.id", "wallet_entries.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_refunds_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "trip_payment_id", name="uq_trip_refunds_1"),
        sa.UniqueConstraint("tenant_id", "wallet_entry_id", name="uq_trip_refunds_2"),
        sa.CheckConstraint("amount BETWEEN 1 AND 9007199254740991", name="rule_1"),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name="rule_2"),
        sa.Index("ix_trip_refunds_tenant_trip_id", "tenant_id", "trip_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_payment_id: Mapped[str] = mapped_column(sa.String(128))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    amount: Mapped[int] = mapped_column(sa.BigInteger())
    currency: Mapped[str] = mapped_column(sa.Text())
    wallet_entry_id: Mapped[str] = mapped_column(sa.String(128))
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class TripRollCall(Base):
    __tablename__ = "trip_roll_calls"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["taken_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_roll_calls_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_trip_roll_calls_1"),
        sa.CheckConstraint(_label("point", 100), name="rule_1"),
        sa.Index("ix_trip_roll_calls_tenant_trip_id", "tenant_id", "trip_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    point: Mapped[str] = mapped_column(sa.Text())
    taken_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    taken_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(128))


class TripRollCallMark(Base):
    __tablename__ = "trip_roll_call_marks"
    __table_args__ = (
        sa.ForeignKeyConstraint(["roll_call_id", "tenant_id"], ["trip_roll_calls.id", "trip_roll_calls.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "roll_call_id", "learner_id", name="uq_trip_roll_call_marks_1"),
        sa.CheckConstraint("position BETWEEN 0 AND 499", name="rule_1"),
        sa.CheckConstraint("status IN ('present','missing','with_guardian')", name="rule_2"),
        sa.Index("ix_trip_roll_call_marks_tenant_roll_call_id", "tenant_id", "roll_call_id"),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True)
    roll_call_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    position: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    status: Mapped[str] = mapped_column(sa.Text())
