"""Tenant-owned higher-ed records. Replay digests stay on the server."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column, relationship

from nexus.core.models import ID_LENGTH, Base, id_column
from nexus.modules.m15.models import YearLevel


def _fk(column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def _ref(table: str) -> sa.UniqueConstraint:
    return sa.UniqueConstraint("id", "tenant_id", name=f"uq_{table}_ref_tenant")


def _member(table: str, parent: str, member: str) -> sa.UniqueConstraint:
    return sa.UniqueConstraint(parent, member, name=f"uq_{table}_member")


def _credits(*columns: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(" AND ".join(f"m42_credits_valid({column})" for column in columns), name="credits_valid")


def _text(column: str, maximum: int) -> sa.CheckConstraint:
    return sa.CheckConstraint(
        f"{column} = btrim({column}) AND length({column}) BETWEEN 1 AND {maximum}", name=f"{column}_valid"
    )


# Migration 0058 adds this key to support registration windows' tenant-bound reference.
Base.metadata.tables[YearLevel.__tablename__].append_constraint(_ref(YearLevel.__tablename__))


class TenantRow:
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)


class HigherEdRow(TenantRow):
    id: Mapped[str] = id_column(primary_key=True)


class ProgramRequirement(HigherEdRow, Base):
    __tablename__ = "program_requirements"
    __table_args__ = (
        _fk("program_id", "programs"),
        _ref("program_requirements"),
        _text("name", 200),
        sa.CheckConstraint(
            "category IN ('core', 'elective', 'open_elective', 'ability_enhancement', 'skill', 'project', 'other')",
            name="category_valid",
        ),
        sa.CheckConstraint("credit_system IN ('cbcs', 'ects', 'semester_hours', 'custom')", name="credit_system_valid"),
        _credits("min_credits", "max_credits"),
        sa.CheckConstraint("max_credits >= min_credits", name="credit_range_valid"),
    )
    program_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    name: Mapped[str] = mapped_column(sa.String(200))
    category: Mapped[str] = mapped_column(sa.String(20))
    credit_system: Mapped[str] = mapped_column(sa.String(14))
    min_credits: Mapped[Decimal] = mapped_column(sa.Numeric())
    max_credits: Mapped[Decimal | None] = mapped_column(sa.Numeric())
    effective_from_year_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    subjects: Mapped[list[ProgramRequirementSubject]] = relationship(
        lazy="selectin", order_by="ProgramRequirementSubject.position"
    )

    @property
    def subject_ids(self) -> list[str]:
        return [row.subject_id for row in self.subjects]


class ProgramRequirementSubject(TenantRow, Base):
    __tablename__ = "program_requirement_subjects"
    __table_args__ = (
        _fk("requirement_id", "program_requirements"),
        _fk("subject_id", "subjects"),
        _member("program_requirement_subjects", "requirement_id", "subject_id"),
        sa.CheckConstraint("position BETWEEN 1 AND 200", name="position_valid"),
    )
    requirement_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    position: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    subject_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))


class RegistrationWindow(HigherEdRow, Base):
    __tablename__ = "registration_windows"
    __table_args__ = (
        _fk("program_id", "programs"),
        _fk("year_level_id", "year_levels"),
        _ref("registration_windows"),
        _credits("min_credits", "max_credits"),
        sa.CheckConstraint("max_credits >= min_credits", name="credit_range_valid"),
        sa.CheckConstraint("closes_at > opens_at", name="closes_valid"),
        sa.CheckConstraint("status IN ('draft', 'open', 'closed')", name="status_valid"),
    )
    program_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    year_level_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    academic_year_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    period_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    opens_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    closes_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    min_credits: Mapped[Decimal] = mapped_column(sa.Numeric())
    max_credits: Mapped[Decimal] = mapped_column(sa.Numeric())
    status: Mapped[str] = mapped_column(sa.String(6))


class ElectiveRegistration(HigherEdRow, Base):
    __tablename__ = "elective_registrations"
    __table_args__ = (
        _fk("window_id", "registration_windows"),
        _fk("learner_id", "learners"),
        _fk("decided_by_staff_profile_id", "role_profiles"),
        _ref("elective_registrations"),
        sa.CheckConstraint(
            "status IN ('submitted', 'confirmed', 'waitlisted', 'rejected', 'withdrawn')", name="status_valid"
        ),
        sa.CheckConstraint(
            "(status IN ('confirmed', 'rejected')) = (decided_by_staff_profile_id IS NOT NULL) "
            "AND (status IN ('confirmed', 'rejected')) = (decided_at IS NOT NULL)",
            name="decision_valid",
        ),
        sa.Index("ix_elective_registrations_window", "window_id"),
        sa.Index("ix_elective_registrations_learner", "learner_id"),
    )
    window_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    learner_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    status: Mapped[str] = mapped_column(sa.String(10))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    client_id: Mapped[str] = mapped_column(sa.Uuid(as_uuid=False))
    submitted_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    decision_keys: Mapped[list[str]] = mapped_column(sa.ARRAY(sa.String(64)), server_default="{}")
    choices: Mapped[list[ElectiveRegistrationChoice]] = relationship(
        lazy="selectin", order_by="ElectiveRegistrationChoice.priority"
    )


class ElectiveRegistrationChoice(TenantRow, Base):
    __tablename__ = "elective_registration_choices"
    __table_args__ = (
        _fk("registration_id", "elective_registrations"),
        _fk("subject_offering_id", "subject_offerings"),
        _member("elective_registration_choices", "registration_id", "subject_offering_id"),
        sa.CheckConstraint("priority BETWEEN 1 AND 20", name="priority_valid"),
    )
    registration_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    priority: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    subject_offering_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))


class DegreeAudit(HigherEdRow, Base):
    __tablename__ = "degree_audits"
    __table_args__ = (
        _fk("learner_id", "learners"),
        _fk("program_id", "programs"),
        _ref("degree_audits"),
        _credits("credits_earned", "credits_required"),
        sa.CheckConstraint("gpa_scale IN (4, 5, 10) AND gpa BETWEEN 0 AND gpa_scale", name="gpa_valid"),
        sa.Index("ix_degree_audits_learner", "learner_id"),
    )
    learner_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    program_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    computed_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    credits_earned: Mapped[Decimal] = mapped_column(sa.Numeric())
    credits_required: Mapped[Decimal] = mapped_column(sa.Numeric())
    gpa: Mapped[Decimal | None] = mapped_column(sa.Numeric())
    gpa_scale: Mapped[int] = mapped_column(sa.Integer())
    eligible_to_graduate: Mapped[bool] = mapped_column(sa.Boolean())
    requirements: Mapped[list[DegreeAuditRequirement]] = relationship(
        lazy="selectin", order_by="DegreeAuditRequirement.position"
    )


class DegreeAuditRequirement(TenantRow, Base):
    __tablename__ = "degree_audit_requirements"
    __table_args__ = (
        _fk("audit_id", "degree_audits"),
        _fk("requirement_id", "program_requirements"),
        _member("degree_audit_requirements", "audit_id", "requirement_id"),
        sa.CheckConstraint("position BETWEEN 1 AND 50", name="position_valid"),
        _credits("credits_earned", "credits_required"),
        sa.CheckConstraint("satisfied = (credits_earned >= credits_required)", name="satisfied_valid"),
    )
    audit_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    position: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    requirement_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    credits_earned: Mapped[Decimal] = mapped_column(sa.Numeric())
    credits_required: Mapped[Decimal] = mapped_column(sa.Numeric())
    satisfied: Mapped[bool] = mapped_column(sa.Boolean())


class Thesis(HigherEdRow, Base):
    __tablename__ = "theses"
    __table_args__ = (
        _fk("learner_id", "learners"),
        _ref("theses"),
        _text("title", 300),
        _text("external_examiner_name", 200),
        sa.CheckConstraint(
            "stage IN ('proposal', 'in_progress', 'submitted', 'under_examination', "
            "'revisions', 'accepted', 'withdrawn')",
            name="stage_valid",
        ),
        sa.CheckConstraint("updated_at >= created_at", name="updated_valid"),
        sa.Index("ix_theses_learner", "learner_id"),
    )
    learner_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    title: Mapped[str] = mapped_column(sa.String(300))
    stage: Mapped[str] = mapped_column(sa.String(17))
    external_examiner_name: Mapped[str | None] = mapped_column(sa.String(200))
    originality_signal_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    supervisors: Mapped[list[ThesisSupervisor]] = relationship(lazy="selectin", order_by="ThesisSupervisor.position")
    milestones: Mapped[list[ThesisMilestone]] = relationship(lazy="selectin", order_by="ThesisMilestone.position")

    @property
    def supervisor_staff_profile_ids(self) -> list[str]:
        return [row.staff_profile_id for row in self.supervisors]


class ThesisSupervisor(TenantRow, Base):
    __tablename__ = "thesis_supervisors"
    __table_args__ = (
        _fk("thesis_id", "theses"),
        _fk("staff_profile_id", "role_profiles"),
        _member("thesis_supervisors", "thesis_id", "staff_profile_id"),
        sa.CheckConstraint("position BETWEEN 1 AND 3", name="position_valid"),
    )
    thesis_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    position: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))


class ThesisMilestone(TenantRow, Base):
    __tablename__ = "thesis_milestones"
    __table_args__ = (
        _fk("thesis_id", "theses"),
        sa.CheckConstraint("position BETWEEN 1 AND 20", name="position_valid"),
        _text("name", 200),
    )
    thesis_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    position: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    name: Mapped[str] = mapped_column(sa.String(200))
    due_on: Mapped[date] = mapped_column(sa.Date())
    completed_on: Mapped[date | None] = mapped_column(sa.Date())


class PathAdvice(HigherEdRow, Base):
    __tablename__ = "path_advice"
    __table_args__ = (
        _fk("learner_id", "learners"),
        _fk("reviewed_by_staff_profile_id", "role_profiles"),
        _ref("path_advice"),
        sa.CheckConstraint("ai_generated", name="ai_valid"),
        sa.CheckConstraint("tier IN ('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')", name="tier_valid"),
        sa.CheckConstraint("status IN ('draft', 'reviewed')", name="status_valid"),
        sa.CheckConstraint(
            "(status = 'reviewed') = (reviewed_by_staff_profile_id IS NOT NULL) "
            "AND (status = 'reviewed') = (reviewed_at IS NOT NULL)",
            name="review_valid",
        ),
        sa.CheckConstraint("m42_warnings_valid(warnings)", name="warnings_valid"),
        sa.Index("ix_path_advice_learner", "learner_id"),
    )
    learner_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    ai_generated: Mapped[bool] = mapped_column(sa.Boolean())
    tier: Mapped[str] = mapped_column(sa.String(16))
    warnings: Mapped[list[str]] = mapped_column(sa.ARRAY(sa.String(300)))
    status: Mapped[str] = mapped_column(sa.String(8))
    reviewed_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    reviewed_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    review_key: Mapped[str | None] = mapped_column(sa.String(64))
    suggestions: Mapped[list[PathAdviceSuggestion]] = relationship(
        lazy="selectin", order_by="PathAdviceSuggestion.position"
    )


class PathAdviceSuggestion(TenantRow, Base):
    __tablename__ = "path_advice_suggestions"
    __table_args__ = (
        _fk("advice_id", "path_advice"),
        _fk("subject_id", "subjects"),
        sa.CheckConstraint("position BETWEEN 1 AND 10", name="position_valid"),
        _text("reason", 300),
    )
    advice_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    position: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    subject_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    reason: Mapped[str] = mapped_column(sa.String(300))
