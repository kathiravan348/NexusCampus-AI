"""M61 health records (0102)."""

from datetime import date, datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base


def _ref(column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


class HealthFile(Base):
    __tablename__ = "health_files"
    __table_args__ = (
        _ref("learner_id", "learners"),
        _ref("uploaded_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("id ~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'", name="file_id"),
        sa.CheckConstraint("size_bytes BETWEEN 1 AND 10485760", name="size"),
        sa.CheckConstraint("sha256 ~ '^[a-f0-9]{64}$'", name="sha256"),
        sa.CheckConstraint("purpose IN ('allergy_plan', 'immunisation_evidence')", name="purpose"),
        sa.CheckConstraint("content_type IN ('application/pdf', 'image/jpeg', 'image/png')", name="content_type"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_health_files_ref_tenant"),
        sa.Index("ix_health_files_tenant_learner_id", "tenant_id", "learner_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    purpose: Mapped[str] = mapped_column(sa.Text())
    learner_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    content_type: Mapped[str] = mapped_column(sa.Text())
    size_bytes: Mapped[int] = mapped_column(sa.Integer())
    sha256: Mapped[str] = mapped_column(sa.Text())
    object_key: Mapped[str] = mapped_column(sa.Text())
    uploaded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    completed_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))


class ClinicVisit(Base):
    __tablename__ = "clinic_visits"
    __table_args__ = (
        _ref("campus_id", "campuses"),
        _ref("seen_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("(outcome IS NULL) = (left_at IS NULL)", name="close_iff"),
        sa.CheckConstraint("left_at >= arrived_at", name="left_order"),
        sa.CheckConstraint(
            "patient_kind <> 'learner' OR outcome NOT IN ('sent_home','hospital') OR guardian_notified_at IS NOT NULL",
            name="notice",
        ),
        sa.CheckConstraint("updated_at >= created_at", name="updated_order"),
        sa.CheckConstraint("patient_kind IN ('learner', 'staff')", name="patient_kind"),
        sa.CheckConstraint("m87_valid_ciphertext(complaint)", name="complaint_sealed"),
        sa.CheckConstraint("m87_valid_ciphertext(assessment)", name="assessment_sealed"),
        sa.CheckConstraint(
            "outcome IN ('returned_to_class', 'rested', 'sent_home', 'referred', 'hospital')", name="outcome"
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_clinic_visits_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_clinic_visits_tenant_client_id"),
        sa.Index("ix_clinic_visits_tenant_arrived_at", "tenant_id", "arrived_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    campus_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    patient_kind: Mapped[str] = mapped_column(sa.Text())
    patient_ref_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    arrived_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    left_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    complaint: Mapped[str] = mapped_column(sa.Text())
    assessment: Mapped[str | None] = mapped_column(sa.Text())
    outcome: Mapped[str | None] = mapped_column(sa.Text())
    guardian_notified_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    seen_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class MedicationOrder(Base):
    __tablename__ = "medication_orders"
    __table_args__ = (
        _ref("learner_id", "learners"),
        _ref("consent_file_id", "health_files"),
        _ref("created_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("ends_on >= starts_on", name="date_order"),
        sa.CheckConstraint("updated_at >= created_at", name="updated_order"),
        sa.CheckConstraint("m87_valid_ciphertext(name)", name="name_sealed"),
        sa.CheckConstraint("m87_valid_ciphertext(dose)", name="dose_sealed"),
        sa.CheckConstraint("route IN ('oral', 'inhaled', 'topical', 'injection', 'other')", name="route"),
        sa.CheckConstraint("schedule IN ('as_needed', 'daily', 'with_meals', 'other')", name="schedule"),
        sa.CheckConstraint("m87_valid_ciphertext(instructions)", name="instructions_sealed"),
        sa.CheckConstraint("m87_valid_ciphertext(stored_at)", name="stored_at_sealed"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_medication_orders_ref_tenant"),
        sa.Index("ix_medication_orders_tenant_learner_id", "tenant_id", "learner_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    learner_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    name: Mapped[str] = mapped_column(sa.Text())
    dose: Mapped[str] = mapped_column(sa.Text())
    route: Mapped[str] = mapped_column(sa.Text())
    schedule: Mapped[str] = mapped_column(sa.Text())
    instructions: Mapped[str] = mapped_column(sa.Text())
    starts_on: Mapped[date] = mapped_column(sa.Date())
    ends_on: Mapped[date | None] = mapped_column(sa.Date())
    consent_file_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    stored_at: Mapped[str] = mapped_column(sa.Text())
    created_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class MedicationAdministration(Base):
    __tablename__ = "medication_administrations"
    __table_args__ = (
        _ref("order_id", "medication_orders"),
        _ref("given_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("outcome IN ('given', 'refused', 'missed', 'not_available')", name="outcome"),
        sa.CheckConstraint("m87_valid_ciphertext(note)", name="note_sealed"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_medication_administrations_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_medication_administrations_tenant_client_id"),
        sa.Index("ix_medication_administrations_tenant_order_id", "tenant_id", "order_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    order_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    given_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    outcome: Mapped[str] = mapped_column(sa.Text())
    note: Mapped[str | None] = mapped_column(sa.Text())
    given_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))


class Immunisation(Base):
    __tablename__ = "immunisations"
    __table_args__ = (
        _ref("learner_id", "learners"),
        _ref("evidence_file_id", "health_files"),
        _ref("recorded_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("dose_number BETWEEN 1 AND 10", name="dose_number"),
        sa.CheckConstraint("m87_valid_ciphertext(vaccine)", name="vaccine_sealed"),
        sa.CheckConstraint("source IN ('clinic', 'guardian_record', 'outside_provider')", name="source"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_immunisations_ref_tenant"),
        sa.Index("ix_immunisations_tenant_learner_id", "tenant_id", "learner_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    learner_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    vaccine: Mapped[str] = mapped_column(sa.Text())
    dose_number: Mapped[int] = mapped_column(sa.Integer())
    given_on: Mapped[date] = mapped_column(sa.Date())
    source: Mapped[str] = mapped_column(sa.Text())
    evidence_file_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Allergy(Base):
    __tablename__ = "allergies"
    __table_args__ = (
        _ref("learner_id", "learners"),
        _ref("emergency_plan_file_id", "health_files"),
        _ref("verified_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("severity <> 'anaphylaxis' OR emergency_plan_file_id IS NOT NULL", name="plan"),
        sa.CheckConstraint("updated_at >= created_at", name="updated_order"),
        sa.CheckConstraint("m87_valid_ciphertext(allergen)", name="allergen_sealed"),
        sa.CheckConstraint(
            "cardinality(allergen_tags) <= 14 AND allergen_tags <@ "
            "ARRAY['gluten', 'crustaceans', 'eggs', 'fish', 'peanuts', "
            "'soy', 'milk', 'tree_nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs'] "
            "AND m61_unique_tags(allergen_tags)",
            name="allergen_tags",
        ),
        sa.CheckConstraint("severity IN ('mild', 'moderate', 'severe', 'anaphylaxis')", name="severity"),
        sa.CheckConstraint("m87_valid_ciphertext(reaction)", name="reaction_sealed"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_allergies_ref_tenant"),
        sa.Index("ix_allergies_tenant_learner_id", "tenant_id", "learner_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    learner_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    allergen: Mapped[str] = mapped_column(sa.Text())
    allergen_tags: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    severity: Mapped[str] = mapped_column(sa.Text())
    reaction: Mapped[str | None] = mapped_column(sa.Text())
    emergency_plan_file_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    verified_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class HealthIncident(Base):
    __tablename__ = "health_incidents"
    __table_args__ = (
        _ref("campus_id", "campuses"),
        _ref("learner_id", "learners"),
        _ref("emergency_event_id", "emergency_events"),
        _ref("clinic_visit_id", "clinic_visits"),
        _ref("reported_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("injury = 'none' OR guardian_notified_at IS NOT NULL", name="notice"),
        sa.CheckConstraint("m87_valid_ciphertext(place)", name="place_sealed"),
        sa.CheckConstraint("m87_valid_ciphertext(description)", name="description_sealed"),
        sa.CheckConstraint("injury IN ('none', 'minor', 'needs_treatment', 'serious')", name="injury"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_health_incidents_ref_tenant"),
        sa.Index("ix_health_incidents_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index("ix_health_incidents_tenant_occurred_at", "tenant_id", "occurred_at"),
        sa.Index("ix_health_incidents_tenant_emergency_event_id", "tenant_id", "emergency_event_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    campus_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    learner_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    occurred_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    place: Mapped[str] = mapped_column(sa.Text())
    description: Mapped[str] = mapped_column(sa.Text())
    injury: Mapped[str] = mapped_column(sa.Text())
    emergency_event_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    clinic_visit_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    guardian_notified_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    reported_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
