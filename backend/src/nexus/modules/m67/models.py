"""M67 placement mappings."""

from datetime import date, datetime

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label


class Recruiter(Base):
    __tablename__ = "recruiters"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_recruiters_ref_tenant"),
        sa.CheckConstraint(_label("name", 200), name="rule_1"),
        sa.CheckConstraint(_label("sector", 60), name="rule_2"),
        sa.CheckConstraint(_label("contact_name", 200), name="rule_3"),
        sa.CheckConstraint(_label("contact_email", 254), name="rule_4"),
        sa.CheckConstraint("website IS NULL OR website ~ '^https://[^[:space:]/?#]+'", name="rule_5"),
        sa.CheckConstraint("status IN ('active','blocked')", name="rule_6"),
        sa.CheckConstraint(
            "contact_email COLLATE \"C\" ~ '^(?![.])(?!.*[.][.])([A-Za-z0-9_''+.-]*[A-Za-z0-9_+-])"
            "@([A-Za-z0-9][A-Za-z0-9-]*[.])+[A-Za-z]{2,}$'",
            name="rule_7",
        ),
        sa.Index("ix_recruiters_tenant_name", "tenant_id", "name"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    name: Mapped[str] = mapped_column(sa.Text())
    sector: Mapped[str] = mapped_column(sa.Text())
    website: Mapped[str | None] = mapped_column(sa.Text())
    contact_name: Mapped[str] = mapped_column(sa.Text())
    contact_email: Mapped[str] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.Text())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Drive(Base):
    __tablename__ = "placement_drives"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_placement_drives_ref_tenant"),
        sa.ForeignKeyConstraint(["recruiter_id", "tenant_id"], ["recruiters.id", "recruiters.tenant_id"]),
        sa.CheckConstraint(_label("title", 200), name="rule_1"),
        sa.CheckConstraint("cardinality(roles) BETWEEN 1 AND 10 AND m67_labels(roles,80)", name="rule_2"),
        sa.CheckConstraint("mode IN ('on_campus','virtual','off_campus')", name="rule_3"),
        sa.CheckConstraint("closes_at > opens_at", name="rule_4"),
        sa.CheckConstraint(
            "cardinality(eligible_programme_ids) <= 50 AND m67_ids(eligible_programme_ids) AND "
            "m67_unique(eligible_programme_ids)",
            name="rule_5",
        ),
        sa.CheckConstraint("min_grade_point_bps BETWEEN 0 AND 10000", name="rule_6"),
        sa.CheckConstraint("cardinality(graduation_years) <= 5 AND m67_years(graduation_years)", name="rule_7"),
        sa.CheckConstraint("max_active_backlogs BETWEEN 0 AND 20", name="rule_8"),
        sa.CheckConstraint(
            "cardinality(rounds) BETWEEN 1 AND 8 AND m67_labels(rounds,40) AND m67_unique(rounds)",
            name="rule_9",
        ),
        sa.CheckConstraint("ctc_min BETWEEN 0 AND 9007199254740991", name="rule_10"),
        sa.CheckConstraint("ctc_max BETWEEN 0 AND 9007199254740991", name="rule_11"),
        sa.CheckConstraint("ctc_min <= ctc_max", name="rule_12"),
        sa.CheckConstraint("(currency IS NOT NULL) = (ctc_min IS NOT NULL OR ctc_max IS NOT NULL)", name="rule_13"),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name="rule_14"),
        sa.CheckConstraint("status IN ('draft','open','closed','completed')", name="rule_15"),
        sa.CheckConstraint("updated_at >= created_at", name="rule_16"),
        sa.Index("ix_placement_drives_tenant_opens_at", "tenant_id", "opens_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    recruiter_id: Mapped[str] = mapped_column(sa.String(128))
    title: Mapped[str] = mapped_column(sa.Text())
    roles: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    mode: Mapped[str] = mapped_column(sa.Text())
    opens_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    closes_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    eligible_programme_ids: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    min_grade_point_bps: Mapped[int | None] = mapped_column(sa.Integer())
    graduation_years: Mapped[list[int]] = mapped_column(ARRAY(sa.Integer()))
    max_active_backlogs: Mapped[int | None] = mapped_column(sa.Integer())
    rounds: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    ctc_min: Mapped[int | None] = mapped_column(sa.BigInteger())
    ctc_max: Mapped[int | None] = mapped_column(sa.BigInteger())
    currency: Mapped[str | None] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.Text())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class PlacementFile(Base):
    __tablename__ = "placement_files"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_placement_files_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["application_id", "tenant_id"],
            ["placement_applications.id", "placement_applications.tenant_id"],
            name="fk_placement_files_application",
            use_alter=True,
        ),
        sa.ForeignKeyConstraint(["uploaded_by_learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["uploaded_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint("kind IN ('resume','offer_letter')", name="rule_1"),
        sa.CheckConstraint("(kind = 'offer_letter') = (application_id IS NOT NULL)", name="rule_2"),
        sa.CheckConstraint("content_type = 'application/pdf'", name="rule_3"),
        sa.CheckConstraint("size_bytes BETWEEN 1 AND 5242880", name="rule_4"),
        sa.CheckConstraint("sha256 ~ '^[a-f0-9]{64}$'", name="rule_5"),
        sa.CheckConstraint("(kind = 'resume') = (uploaded_by_learner_id IS NOT NULL)", name="rule_6"),
        sa.CheckConstraint("(kind = 'offer_letter') = (uploaded_by_staff_profile_id IS NOT NULL)", name="rule_7"),
        sa.CheckConstraint("id ~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'", name="rule_8"),
        sa.Index("ix_placement_files_tenant_learner_id", "tenant_id", "learner_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    kind: Mapped[str] = mapped_column(sa.Text())
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    application_id: Mapped[str | None] = mapped_column(sa.String(128))
    content_type: Mapped[str] = mapped_column(sa.Text())
    size_bytes: Mapped[int] = mapped_column(sa.Integer())
    sha256: Mapped[str] = mapped_column(sa.Text())
    object_key: Mapped[str] = mapped_column(sa.Text())
    uploaded_by_learner_id: Mapped[str | None] = mapped_column(sa.String(128))
    uploaded_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    uploaded_by_user_id: Mapped[str] = mapped_column(sa.String(128))
    expires_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Application(Base):
    __tablename__ = "placement_applications"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_placement_applications_ref_tenant"),
        sa.ForeignKeyConstraint(["drive_id", "tenant_id"], ["placement_drives.id", "placement_drives.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["resume_file_id", "tenant_id"], ["placement_files.id", "placement_files.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint("current_round BETWEEN 0 AND 8", name="rule_1"),
        sa.CheckConstraint(
            "status IN ('applied','shortlisted','in_rounds','selected','not_selected','withdrawn')",
            name="rule_2",
        ),
        sa.CheckConstraint("status <> 'not_selected' OR decided_by_staff_profile_id IS NOT NULL", name="rule_3"),
        sa.CheckConstraint("updated_at >= created_at", name="rule_4"),
        sa.Index("ix_placement_applications_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index("ix_placement_applications_tenant_drive_id", "tenant_id", "drive_id"),
        sa.Index(
            "uq_live_placement_application",
            "tenant_id",
            "drive_id",
            "learner_id",
            unique=True,
            postgresql_where=sa.text("status <> 'withdrawn'"),
        ),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    drive_id: Mapped[str] = mapped_column(sa.String(128))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    resume_file_id: Mapped[str] = mapped_column(sa.String(128))
    current_round: Mapped[int] = mapped_column(sa.Integer())
    status: Mapped[str] = mapped_column(sa.Text())
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Offer(Base):
    __tablename__ = "placement_offers"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_placement_offers_ref_tenant"),
        sa.ForeignKeyConstraint(
            ["application_id", "tenant_id"],
            ["placement_applications.id", "placement_applications.tenant_id"],
        ),
        sa.ForeignKeyConstraint(
            ["offer_letter_file_id", "tenant_id"],
            ["placement_files.id", "placement_files.tenant_id"],
        ),
        sa.UniqueConstraint("tenant_id", "offer_letter_file_id"),
        sa.CheckConstraint(_label("role", 80), name="rule_1"),
        sa.CheckConstraint("ctc_annual BETWEEN 0 AND 9007199254740991", name="rule_2"),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name="rule_3"),
        sa.CheckConstraint("status IN ('offered','accepted','declined','revoked')", name="rule_4"),
        sa.CheckConstraint("(status IN ('accepted','declined')) = (responded_at IS NOT NULL)", name="rule_5"),
        sa.CheckConstraint("responded_at >= created_at", name="rule_6"),
        sa.Index("ix_placement_offers_tenant_application_id", "tenant_id", "application_id"),
        sa.Index(
            "uq_live_placement_offer",
            "tenant_id",
            "application_id",
            unique=True,
            postgresql_where=sa.text("status IN ('offered','accepted')"),
        ),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    application_id: Mapped[str] = mapped_column(sa.String(128))
    role: Mapped[str] = mapped_column(sa.Text())
    ctc_annual: Mapped[int] = mapped_column(sa.BigInteger())
    currency: Mapped[str] = mapped_column(sa.Text())
    joining_on: Mapped[date | None] = mapped_column(sa.Date())
    offer_letter_file_id: Mapped[str | None] = mapped_column(sa.String(128))
    status: Mapped[str] = mapped_column(sa.Text())
    responded_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Guidance(Base):
    __tablename__ = "guidance_sessions"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_guidance_sessions_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["counsellor_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint(_label("topic", 120), name="rule_1"),
        sa.CheckConstraint("notes IS NULL OR m87_valid_ciphertext(notes)", name="rule_2"),
        sa.CheckConstraint("next_step IS NULL OR m87_valid_ciphertext(next_step)", name="rule_3"),
        sa.Index("ix_guidance_sessions_tenant_learner_id", "tenant_id", "learner_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    counsellor_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    topic: Mapped[str] = mapped_column(sa.Text())
    notes: Mapped[str | None] = mapped_column(sa.Text())
    next_step: Mapped[str | None] = mapped_column(sa.Text())


class ResumeReview(Base):
    __tablename__ = "resume_reviews"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_resume_reviews_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["application_id", "tenant_id"],
            ["placement_applications.id", "placement_applications.tenant_id"],
        ),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(suggestions) = 'array' THEN jsonb_array_length(suggestions) BETWEEN 1 "
            "AND 10 ELSE false END",
            name="rule_1",
        ),
        sa.CheckConstraint("cardinality(reasons) BETWEEN 1 AND 5 AND m53_valid_reasons(reasons)", name="rule_2"),
        sa.Index("ix_resume_reviews_tenant_learner_id", "tenant_id", "learner_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    application_id: Mapped[str | None] = mapped_column(sa.String(128))
    suggestions: Mapped[list[dict[str, object]]] = mapped_column(JSONB())
    reasons: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class JobMatch(Base):
    __tablename__ = "job_matches"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_job_matches_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["drive_id", "tenant_id"], ["placement_drives.id", "placement_drives.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.UniqueConstraint("tenant_id", "learner_id", "drive_id"),
        sa.CheckConstraint("band IN ('strong','possible','weak')", name="rule_1"),
        sa.CheckConstraint("cardinality(reasons) BETWEEN 1 AND 5 AND m53_valid_reasons(reasons)", name="rule_2"),
        sa.CheckConstraint("decision IN ('pending','shown','dismissed')", name="rule_3"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)", name="rule_4"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_at IS NOT NULL)", name="rule_5"),
        sa.CheckConstraint("decided_at >= created_at", name="rule_6"),
        sa.Index("ix_job_matches_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index("ix_job_matches_tenant_drive_id", "tenant_id", "drive_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    drive_id: Mapped[str] = mapped_column(sa.String(128))
    band: Mapped[str] = mapped_column(sa.Text())
    reasons: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    decision: Mapped[str] = mapped_column(sa.Text())
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
