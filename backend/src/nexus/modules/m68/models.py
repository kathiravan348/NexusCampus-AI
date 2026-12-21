"""M68 internship mappings."""

from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label


class Internship(Base):
    __tablename__ = "internships"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_internships_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["recruiter_id", "tenant_id"], ["recruiters.id", "recruiters.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["mentor_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint(_label("host_name", 200), name="rule_1"),
        sa.CheckConstraint(_label("role", 80), name="rule_2"),
        sa.CheckConstraint(_label("supervisor_name", 200), name="rule_3"),
        sa.CheckConstraint(_label("supervisor_email", 254), name="rule_4"),
        sa.CheckConstraint(
            "supervisor_email COLLATE \"C\" ~ '^(?![.])(?!.*[.][.])([A-Za-z0-9_''+.-]*[A-Za-z0-9_+-])"
            "@([A-Za-z0-9][A-Za-z0-9-]*[.])+[A-Za-z]{2,}$'",
            name="rule_5",
        ),
        sa.CheckConstraint("kind IN ('internship','apprenticeship','industrial_training')", name="rule_6"),
        sa.CheckConstraint("starts_on <= ends_on", name="rule_7"),
        sa.CheckConstraint("required_hours BETWEEN 1 AND 4000", name="rule_8"),
        sa.CheckConstraint("credits BETWEEN 0 AND 60 AND mod(credits, 0.5) = 0", name="rule_9"),
        sa.CheckConstraint("stipend_monthly BETWEEN 0 AND 9007199254740991", name="rule_10"),
        sa.CheckConstraint("(stipend_monthly IS NULL) = (currency IS NULL)", name="rule_11"),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name="rule_12"),
        sa.CheckConstraint("status IN ('planned','active','completed','terminated')", name="rule_13"),
        sa.CheckConstraint(
            "terminated_reason IS NULL OR terminated_reason LIKE 'v1:%'", name="terminated_reason_sealed"
        ),
        sa.CheckConstraint("(status = 'terminated') = (terminated_reason IS NOT NULL)", name="rule_15"),
        sa.CheckConstraint("updated_at >= created_at", name="rule_16"),
        sa.Index("ix_internships_tenant_starts_on", "tenant_id", "starts_on"),
        sa.Index("ix_internships_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index("ix_internships_tenant_mentor_staff_profile_id", "tenant_id", "mentor_staff_profile_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    kind: Mapped[str] = mapped_column(sa.Text())
    host_name: Mapped[str] = mapped_column(sa.Text())
    recruiter_id: Mapped[str | None] = mapped_column(sa.String(128))
    role: Mapped[str] = mapped_column(sa.Text())
    supervisor_name: Mapped[str] = mapped_column(sa.Text())
    supervisor_email: Mapped[str] = mapped_column(sa.Text())
    mentor_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    starts_on: Mapped[date] = mapped_column(sa.Date())
    ends_on: Mapped[date] = mapped_column(sa.Date())
    required_hours: Mapped[int] = mapped_column(sa.Integer())
    credits: Mapped[Decimal | None] = mapped_column(sa.Numeric(3, 1))
    stipend_monthly: Mapped[int | None] = mapped_column(sa.BigInteger())
    currency: Mapped[str | None] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.Text())
    terminated_reason: Mapped[str | None] = mapped_column(sa.Text())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class LogbookEntry(Base):
    __tablename__ = "logbook_entries"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_logbook_entries_ref_tenant"),
        sa.ForeignKeyConstraint(["internship_id", "tenant_id"], ["internships.id", "internships.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "client_id"),
        sa.UniqueConstraint("tenant_id", "internship_id", "week_starting"),
        sa.CheckConstraint("extract(isodow from week_starting) = 1", name="rule_1"),
        sa.CheckConstraint("tasks IS NULL OR tasks LIKE 'v1:%'", name="tasks_sealed"),
        sa.CheckConstraint("learning IS NULL OR learning LIKE 'v1:%'", name="learning_sealed"),
        sa.CheckConstraint("hours BETWEEN 0 AND 80 AND mod(hours, 0.25) = 0", name="rule_4"),
        sa.CheckConstraint("status IN ('draft','submitted','approved','returned')", name="rule_5"),
        sa.CheckConstraint(
            "supervisor_comment IS NULL OR supervisor_comment LIKE 'v1:%'", name="supervisor_comment_sealed"
        ),
        sa.CheckConstraint("status <> 'returned' OR supervisor_comment IS NOT NULL", name="rule_7"),
        sa.CheckConstraint("(status = 'approved') = (approved_at IS NOT NULL)", name="rule_8"),
        sa.CheckConstraint(
            r"(length(device_id) + regexp_count(device_id, U&'[\+010000-\+10FFFF]')) BETWEEN 1 AND 128",
            name="rule_9",
        ),
        sa.CheckConstraint("updated_at >= created_at", name="rule_10"),
        sa.Index("ix_logbook_entries_tenant_internship_id", "tenant_id", "internship_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    internship_id: Mapped[str] = mapped_column(sa.String(128))
    week_starting: Mapped[date] = mapped_column(sa.Date())
    tasks: Mapped[str] = mapped_column(sa.Text())
    learning: Mapped[str] = mapped_column(sa.Text())
    hours: Mapped[Decimal] = mapped_column(sa.Numeric(4, 2))
    status: Mapped[str] = mapped_column(sa.Text())
    supervisor_comment: Mapped[str | None] = mapped_column(sa.Text())
    approved_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    client_id: Mapped[UUID] = mapped_column(sa.Uuid())
    device_id: Mapped[str | None] = mapped_column(sa.String(128))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class EmployerReview(Base):
    __tablename__ = "employer_reviews"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_employer_reviews_ref_tenant"),
        sa.ForeignKeyConstraint(["internship_id", "tenant_id"], ["internships.id", "internships.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "internship_id", "stage"),
        sa.CheckConstraint("stage IN ('mid','final')", name="rule_1"),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(ratings) = 'array' THEN jsonb_array_length(ratings) BETWEEN 1 AND 8 ELSE false END",
            name="rule_2",
        ),
        sa.CheckConstraint("comments IS NULL OR comments LIKE 'v1:%'", name="comments_sealed"),
        sa.CheckConstraint("submitted_via IN ('portal_link','mentor_entry')", name="rule_4"),
        sa.Index("ix_employer_reviews_tenant_internship_id", "tenant_id", "internship_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    internship_id: Mapped[str] = mapped_column(sa.String(128))
    stage: Mapped[str] = mapped_column(sa.Text())
    ratings: Mapped[list[dict[str, object]]] = mapped_column(JSONB())
    comments: Mapped[str | None] = mapped_column(sa.Text())
    recommend_hire: Mapped[bool | None] = mapped_column(sa.Boolean())
    submitted_via: Mapped[str] = mapped_column(sa.Text())
    submitted_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class LogbookSummary(Base):
    __tablename__ = "logbook_summaries"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_logbook_summaries_ref_tenant"),
        sa.ForeignKeyConstraint(["internship_id", "tenant_id"], ["internships.id", "internships.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint("from_week <= to_week", name="rule_1"),
        sa.CheckConstraint("summary IS NULL OR summary LIKE 'v1:%'", name="summary_sealed"),
        sa.CheckConstraint("reasons IS NULL OR reasons LIKE 'v1:%'", name="reasons_sealed"),
        sa.CheckConstraint("decision IN ('pending','accepted','edited','rejected')", name="rule_4"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)", name="rule_5"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_at IS NOT NULL)", name="rule_6"),
        sa.CheckConstraint("decided_at >= created_at", name="rule_7"),
        sa.Index("ix_logbook_summaries_tenant_internship_id", "tenant_id", "internship_id"),
        sa.Index("ix_logbook_summaries_tenant_created_at", "tenant_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    internship_id: Mapped[str] = mapped_column(sa.String(128))
    from_week: Mapped[date] = mapped_column(sa.Date())
    to_week: Mapped[date] = mapped_column(sa.Date())
    summary: Mapped[str] = mapped_column(sa.Text())
    reasons: Mapped[str] = mapped_column(sa.Text())
    decision: Mapped[str] = mapped_column(sa.Text())
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
