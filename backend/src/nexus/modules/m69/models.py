"""M69 international mobility mappings."""

from datetime import date, datetime
from decimal import Decimal

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label


class InternationalFile(Base):
    __tablename__ = "international_files"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_international_files_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["uploaded_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint("purpose IN ('passport','visa','transfer_evidence')", name="rule_1"),
        sa.CheckConstraint("content_type IN ('application/pdf','image/jpeg','image/png')", name="rule_2"),
        sa.CheckConstraint("size_bytes BETWEEN 1 AND 10485760", name="rule_3"),
        sa.CheckConstraint("sha256 ~ '^[a-f0-9]{64}$'", name="rule_4"),
        sa.CheckConstraint("id ~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'", name="rule_5"),
        sa.Index("ix_international_files_tenant_learner_id", "tenant_id", "learner_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    purpose: Mapped[str] = mapped_column(sa.Text())
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    content_type: Mapped[str] = mapped_column(sa.Text())
    size_bytes: Mapped[int] = mapped_column(sa.Integer())
    sha256: Mapped[str] = mapped_column(sa.Text())
    object_key: Mapped[str] = mapped_column(sa.Text())
    uploaded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    uploaded_by_user_id: Mapped[str] = mapped_column(sa.String(128))
    expires_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Profile(Base):
    __tablename__ = "international_profiles"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_international_profiles_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "learner_id"),
        sa.CheckConstraint("nationality COLLATE \"C\" ~ '^[A-Z]{2}$'", name="rule_1"),
        sa.CheckConstraint("second_nationality COLLATE \"C\" ~ '^[A-Z]{2}$'", name="rule_2"),
        sa.CheckConstraint("second_nationality <> nationality", name="rule_3"),
        sa.CheckConstraint("passport_last4 ~ '^[A-Za-z0-9]{4}$'", name="rule_4"),
        sa.CheckConstraint("cardinality(passport_file_ids) <= 3 AND m69_file_ids(passport_file_ids)", name="rule_5"),
        sa.CheckConstraint("sponsor IN ('self','family','scholarship','employer','government')", name="rule_6"),
        sa.CheckConstraint("updated_at >= created_at", name="rule_7"),
        sa.Index("ix_international_profiles_tenant_learner_id", "tenant_id", "learner_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    nationality: Mapped[str] = mapped_column(sa.Text())
    second_nationality: Mapped[str | None] = mapped_column(sa.Text())
    passport_last4: Mapped[str] = mapped_column(sa.Text())
    passport_expires_on: Mapped[date] = mapped_column(sa.Date())
    passport_file_ids: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    sponsor: Mapped[str] = mapped_column(sa.Text())
    arrival_on: Mapped[date | None] = mapped_column(sa.Date())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Visa(Base):
    __tablename__ = "visa_records"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_visa_records_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.CheckConstraint("country COLLATE \"C\" ~ '^[A-Z]{2}$'", name="rule_1"),
        sa.CheckConstraint("kind IN ('student','exchange','dependant','work','other')", name="rule_2"),
        sa.CheckConstraint("reference_last4 ~ '^[A-Za-z0-9]{4}$'", name="rule_3"),
        sa.CheckConstraint("status IN ('planned','applied','granted','refused','expired')", name="rule_4"),
        sa.CheckConstraint("(status IN ('granted','expired')) = (issued_on IS NOT NULL)", name="rule_5"),
        sa.CheckConstraint("(status IN ('granted','expired')) = (expires_on IS NOT NULL)", name="rule_6"),
        sa.CheckConstraint("expires_on > issued_on", name="rule_7"),
        sa.CheckConstraint("conditions IS NULL OR m87_valid_ciphertext(conditions)", name="rule_8"),
        sa.CheckConstraint("cardinality(file_ids) <= 5 AND m69_file_ids(file_ids)", name="rule_9"),
        sa.CheckConstraint("updated_at >= created_at", name="rule_10"),
        sa.Index("ix_visa_records_tenant_learner_id", "tenant_id", "learner_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    country: Mapped[str] = mapped_column(sa.Text())
    kind: Mapped[str] = mapped_column(sa.Text())
    reference_last4: Mapped[str | None] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.Text())
    issued_on: Mapped[date | None] = mapped_column(sa.Date())
    expires_on: Mapped[date | None] = mapped_column(sa.Date())
    conditions: Mapped[str | None] = mapped_column(sa.Text())
    file_ids: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Agreement(Base):
    __tablename__ = "exchange_agreements"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_exchange_agreements_ref_tenant"),
        sa.CheckConstraint(_label("partner_name", 200), name="rule_1"),
        sa.CheckConstraint("partner_country COLLATE \"C\" ~ '^[A-Z]{2}$'", name="rule_2"),
        sa.CheckConstraint("direction IN ('inbound','outbound','both')", name="rule_3"),
        sa.CheckConstraint("ends_on > starts_on", name="rule_4"),
        sa.CheckConstraint("seats_per_year BETWEEN 1 AND 500", name="rule_5"),
        sa.CheckConstraint("credit_system IN ('ects','us_credit','cbcs','other')", name="rule_6"),
        sa.CheckConstraint("status IN ('draft','active','expired')", name="rule_7"),
        sa.Index("ix_exchange_agreements_tenant_starts_on", "tenant_id", "starts_on"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    partner_name: Mapped[str] = mapped_column(sa.Text())
    partner_country: Mapped[str] = mapped_column(sa.Text())
    direction: Mapped[str] = mapped_column(sa.Text())
    starts_on: Mapped[date] = mapped_column(sa.Date())
    ends_on: Mapped[date] = mapped_column(sa.Date())
    seats_per_year: Mapped[int] = mapped_column(sa.Integer())
    credit_system: Mapped[str] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.Text())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Enrolment(Base):
    __tablename__ = "exchange_enrolments"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_exchange_enrolments_ref_tenant"),
        sa.ForeignKeyConstraint(
            ["agreement_id", "tenant_id"],
            ["exchange_agreements.id", "exchange_agreements.tenant_id"],
        ),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.CheckConstraint("direction IN ('inbound','outbound')", name="rule_1"),
        sa.CheckConstraint(_label("term", 40), name="rule_2"),
        sa.CheckConstraint("status IN ('nominated','accepted','in_progress','completed','withdrawn')", name="rule_3"),
        sa.CheckConstraint("updated_at >= created_at", name="rule_4"),
        sa.Index("ix_exchange_enrolments_tenant_agreement_id", "tenant_id", "agreement_id"),
        sa.Index(
            "uq_live_exchange_enrolment",
            "tenant_id",
            "agreement_id",
            "learner_id",
            unique=True,
            postgresql_where=sa.text("status NOT IN ('completed','withdrawn')"),
        ),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    agreement_id: Mapped[str] = mapped_column(sa.String(128))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    direction: Mapped[str] = mapped_column(sa.Text())
    term: Mapped[str] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.Text())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Transfer(Base):
    __tablename__ = "credit_transfers"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_credit_transfers_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["exchange_enrolment_id", "tenant_id"],
            ["exchange_enrolments.id", "exchange_enrolments.tenant_id"],
        ),
        sa.ForeignKeyConstraint(["mapped_course_id", "tenant_id"], ["subjects.id", "subjects.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint(_label("external_institution", 200), name="rule_1"),
        sa.CheckConstraint(_label("external_course", 120), name="rule_2"),
        sa.CheckConstraint("external_credits BETWEEN 0 AND 60 AND mod(external_credits, 0.5) = 0", name="rule_3"),
        sa.CheckConstraint("granted_credits BETWEEN 0 AND 60 AND mod(granted_credits, 0.5) = 0", name="rule_4"),
        sa.CheckConstraint("status IN ('requested','approved','rejected')", name="rule_5"),
        sa.CheckConstraint("(status = 'approved') = (granted_credits IS NOT NULL)", name="rule_6"),
        sa.CheckConstraint("(status <> 'requested') = (decided_at IS NOT NULL)", name="rule_7"),
        sa.CheckConstraint("(status <> 'requested') = (decided_by_staff_profile_id IS NOT NULL)", name="rule_8"),
        sa.CheckConstraint("decided_at >= created_at", name="rule_9"),
        sa.CheckConstraint("reason IS NULL OR m87_valid_ciphertext(reason)", name="rule_10"),
        sa.CheckConstraint("status <> 'rejected' OR reason IS NOT NULL", name="rule_11"),
        sa.CheckConstraint(
            "cardinality(evidence_file_ids) BETWEEN 1 AND 5 AND m69_file_ids(evidence_file_ids)", name="rule_12"
        ),
        sa.Index("ix_credit_transfers_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index("ix_credit_transfers_tenant_created_at", "tenant_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    exchange_enrolment_id: Mapped[str | None] = mapped_column(sa.String(128))
    external_institution: Mapped[str] = mapped_column(sa.Text())
    external_course: Mapped[str] = mapped_column(sa.Text())
    external_credits: Mapped[Decimal] = mapped_column(sa.Numeric(3, 1))
    mapped_course_id: Mapped[str | None] = mapped_column(sa.String(128))
    granted_credits: Mapped[Decimal | None] = mapped_column(sa.Numeric(3, 1))
    status: Mapped[str] = mapped_column(sa.Text())
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    reason: Mapped[str | None] = mapped_column(sa.Text())
    evidence_file_ids: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Checklist(Base):
    __tablename__ = "mobility_checklists"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_mobility_checklists_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint("destination_country COLLATE \"C\" ~ '^[A-Z]{2}$'", name="rule_1"),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(items) = 'array' THEN jsonb_array_length(items) BETWEEN 1 AND 20 ELSE false END",
            name="rule_2",
        ),
        sa.CheckConstraint("cardinality(reasons) BETWEEN 1 AND 5 AND m53_valid_reasons(reasons)", name="rule_3"),
        sa.CheckConstraint("decision IN ('pending','accepted','dismissed')", name="rule_4"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_at IS NOT NULL)", name="rule_5"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)", name="rule_6"),
        sa.CheckConstraint("decided_at >= created_at", name="rule_7"),
        sa.Index("ix_mobility_checklists_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index("ix_mobility_checklists_tenant_created_at", "tenant_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    destination_country: Mapped[str] = mapped_column(sa.Text())
    items: Mapped[list[dict[str, str]]] = mapped_column(JSONB())
    reasons: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    decision: Mapped[str] = mapped_column(sa.Text())
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
