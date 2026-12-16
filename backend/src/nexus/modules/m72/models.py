"""SQLAlchemy mappings for migration 0096_accreditation (M72; NEX-455).

Frameworks are global (`tenant_id` NULL) or tenant rows; criteria follow their framework's visibility; evidence links
and self-study reports are tenant-owned. All four tables force RLS.
"""

from datetime import datetime
from typing import Any
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base

_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)
_FILE_ID = "~ '^[^:/\\\\[:space:]]+$'"
_DECIDED = "(status IN ('approved', 'submitted'))"
_CK = sa.CheckConstraint


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def _ref(column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def _id() -> Mapped[str]:
    return mapped_column(sa.String(ID_LENGTH), primary_key=True)


def _now() -> Mapped[datetime]:
    return mapped_column(sa.DateTime(timezone=True), server_default=sa.text("now()"))


class AccreditationFramework(Base):
    __tablename__ = "accreditation_frameworks"
    __table_args__ = (
        _CK("code ~ '^[A-Z0-9][A-Z0-9-]{1,31}$'", name="code_valid"),
        _CK(_label("name", 200), name="name_valid"),
        _CK(_label("authority", 200), name="authority_valid"),
        _CK("country IS NULL OR country ~ '^[A-Z]{2}$'", name="country_valid"),
        _CK("m72_valid_types(institution_types)", name="institution_types_valid"),
        _CK(_label("version", 20), name="version_valid"),
        _CK("status IN ('draft', 'active', 'retired')", name="status_valid"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
    )
    id: Mapped[str] = _id()
    tenant_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    code: Mapped[str] = mapped_column(sa.String(32))
    name: Mapped[str] = mapped_column(sa.String(200))
    authority: Mapped[str] = mapped_column(sa.String(200))
    country: Mapped[str | None] = mapped_column(sa.String(2))
    institution_types: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    version: Mapped[str] = mapped_column(sa.String(20))
    status: Mapped[str] = mapped_column(sa.String(7))
    demo: Mapped[bool] = mapped_column(sa.Boolean())
    created_at: Mapped[datetime] = _now()
    updated_at: Mapped[datetime] = _now()


class AccreditationCriterion(Base):
    __tablename__ = "accreditation_criteria"
    __table_args__ = (
        sa.ForeignKeyConstraint(["framework_id"], ["accreditation_frameworks.id"]),
        sa.UniqueConstraint("id", "framework_id", name="uq_accreditation_criteria_ref_framework"),
        sa.UniqueConstraint("framework_id", "code", name="uq_accreditation_criteria_code"),
        sa.ForeignKeyConstraint(
            ["parent_id", "framework_id"], ["accreditation_criteria.id", "accreditation_criteria.framework_id"]
        ),
        _CK("code ~ '^[A-Za-z0-9][A-Za-z0-9.-]{0,31}$'", name="code_valid"),
        _CK(_label("title", 300), name="title_valid"),
        _CK(f"description IS NULL OR ({_label('description', 2000)})", name="description_valid"),
        _CK("weight IS NULL OR weight BETWEEN 0 AND 100", name="weight_valid"),
        _CK("sort_order BETWEEN 0 AND 9999", name="sort_order_valid"),
        _CK("parent_id IS NULL OR parent_id <> id", name="parent_not_self"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
        sa.Index("ix_accreditation_criteria_framework", "framework_id", "sort_order", "id"),
    )
    id: Mapped[str] = _id()
    framework_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    parent_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    code: Mapped[str] = mapped_column(sa.String(32))
    title: Mapped[str] = mapped_column(sa.String(300))
    description: Mapped[str | None] = mapped_column(sa.String(2000))
    weight: Mapped[float | None] = mapped_column(sa.Numeric(5, 2, asdecimal=False))
    sort_order: Mapped[int] = mapped_column(sa.Integer())
    created_at: Mapped[datetime] = _now()
    updated_at: Mapped[datetime] = _now()


class AccreditationEvidenceLink(Base):
    __tablename__ = "accreditation_evidence_links"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        _ref("reviewed_by_staff_profile_id", "role_profiles"),
        sa.ForeignKeyConstraint(["criterion_id"], ["accreditation_criteria.id"]),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_accreditation_evidence_links_client"),
        _CK("source_module ~ '^[MP](0[1-9]|[1-9][0-9])$'", name="source_module_valid"),
        _CK("source_entity IS NULL OR source_entity ~ '^[a-z][a-z0-9_]{1,40}$'", name="source_entity_valid"),
        _CK("(source_entity IS NULL) = (source_id IS NULL)", name="source_ref_together"),
        _CK("source_id IS NOT NULL OR file_id IS NOT NULL", name="source_or_file"),
        _CK(f"file_id IS NULL OR file_id {_FILE_ID}", name="file_id_valid"),
        _CK(_label("summary", 500), name="summary_valid"),
        _CK("status IN ('proposed', 'accepted', 'rejected')", name="status_valid"),
        _CK("(reviewed_by_staff_profile_id IS NOT NULL) = (status <> 'proposed')", name="reviewer_iff_decided"),
        _CK("(reviewed_at IS NOT NULL) = (status <> 'proposed')", name="reviewed_at_iff_decided"),
        _CK("reviewed_at IS NULL OR reviewed_at >= created_at", name="reviewed_at_valid"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
        sa.Index("ix_accreditation_evidence_links_criterion", "tenant_id", "criterion_id", "id"),
    )
    id: Mapped[str] = _id()
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    institution_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    criterion_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    client_id: Mapped[UUID | None] = mapped_column(sa.Uuid())
    source_module: Mapped[str] = mapped_column(sa.String(3))
    source_entity: Mapped[str | None] = mapped_column(sa.String(41))
    source_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    file_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    summary: Mapped[str] = mapped_column(sa.String(500))
    ai_suggested: Mapped[bool] = mapped_column(sa.Boolean())
    status: Mapped[str] = mapped_column(sa.String(8))
    reviewed_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    reviewed_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = _now()
    updated_at: Mapped[datetime] = _now()

    @property
    def source_ref(self) -> dict[str, str] | None:
        if self.source_entity is None or self.source_id is None:
            return None
        return {"entity": self.source_entity, "id": self.source_id}


class AccreditationSelfStudyReport(Base):
    __tablename__ = "accreditation_self_study_reports"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        _ref("approved_by_staff_profile_id", "role_profiles"),
        sa.ForeignKeyConstraint(["framework_id"], ["accreditation_frameworks.id"]),
        _CK(_label("cycle_label", 50), name="cycle_label_valid"),
        _CK("status IN ('drafting', 'in_review', 'approved', 'submitted')", name="status_valid"),
        _CK("m72_valid_sections(sections)", name="sections_valid"),
        _CK(f"(approved_by_staff_profile_id IS NOT NULL) = {_DECIDED}", name="approver_iff_decided"),
        _CK(f"(approved_at IS NOT NULL) = {_DECIDED}", name="approved_at_iff_decided"),
        _CK("approved_at IS NULL OR approved_at >= created_at", name="approved_at_valid"),
        _CK("(submitted_at IS NOT NULL) = (status = 'submitted')", name="submitted_at_iff_submitted"),
        _CK("submitted_at IS NULL OR submitted_at >= approved_at", name="submitted_after_approved"),
        _CK("(output_file_id IS NOT NULL) = (status = 'submitted')", name="output_iff_submitted"),
        _CK(f"output_file_id IS NULL OR output_file_id {_FILE_ID}", name="output_file_id_valid"),
        _CK(f"NOT {_DECIDED} OR m72_sections_reviewed(sections)", name="ai_sections_reviewed"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
        sa.Index("ix_accreditation_self_study_reports_framework", "tenant_id", "framework_id", "id"),
    )
    id: Mapped[str] = _id()
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    institution_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    framework_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    cycle_label: Mapped[str] = mapped_column(sa.String(50))
    status: Mapped[str] = mapped_column(sa.String(9))
    sections: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    approved_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    approved_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    submitted_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    output_file_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    created_at: Mapped[datetime] = _now()
    updated_at: Mapped[datetime] = _now()
