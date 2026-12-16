"""SQLAlchemy mappings for migrations 0090_statutory_returns and 0091_archive (M88; NEX-452, NEX-483).

`statutory_return_packs` is global without `tenant_id` (D176 rule 2, D185); `statutory_return_runs`,
`statutory_return_issues`, `archive_records` and `archive_record_versions` are tenant-owned with forced RLS.
"""

from datetime import date, datetime
from typing import Any
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base, id_column
from nexus.modules.m47.models import StaffRow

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


class StatutoryReturnPack(Base):
    __tablename__ = "statutory_return_packs"
    __table_args__ = (
        sa.UniqueConstraint("code", "version", name="uq_statutory_return_packs_code_version"),
        _CK("code ~ '^[A-Z0-9-]{2,40}$'", name="code_valid"),
        _CK("country_code ~ '^[A-Z]{2}$'", name="country_code_valid"),
        _CK(_label("name", 200), name="name_valid"),
        _CK(_label("authority", 200), name="authority_valid"),
        _CK("version >= 1", name="version_valid"),
        _CK("effective_to IS NULL OR effective_to > effective_from", name="dates_valid"),
        _CK("m88_valid_institution_types(institution_types)", name="institution_types_valid"),
        _CK("m88_valid_fields(fields)", name="fields_valid"),
        _CK(_label("source", 500), name="source_valid"),
    )
    id: Mapped[str] = id_column(primary_key=True)
    code: Mapped[str] = mapped_column(sa.String(40))
    country_code: Mapped[str] = mapped_column(sa.String(2))
    name: Mapped[str] = mapped_column(sa.String(200))
    authority: Mapped[str] = mapped_column(sa.String(200))
    version: Mapped[int] = mapped_column(sa.Integer())
    effective_from: Mapped[date] = mapped_column(sa.Date())
    effective_to: Mapped[date | None] = mapped_column(sa.Date())
    institution_types: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    fields: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    source: Mapped[str] = mapped_column(sa.String(500))
    demo: Mapped[bool] = mapped_column(sa.Boolean())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.text("now()"))


class StatutoryReturnRun(StaffRow, Base):
    __tablename__ = "statutory_return_runs"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        _ref("prepared_by_staff_profile_id", "role_profiles"),
        _ref("submitted_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_statutory_return_runs_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_statutory_return_runs_tenant_client"),
        _CK(_label("period_label", 40), name="period_label_valid"),
        _CK(
            "status IN ('draft', 'validating', 'needs_fixes', 'ready', 'submitted', 'accepted', 'rejected')",
            name="status_valid",
        ),
        _CK("error_count >= 0 AND warning_count >= 0", name="counts_valid"),
        _CK("status <> 'ready' OR error_count = 0", name="ready_zero_errors"),
        _CK(
            "(output_file_id IS NOT NULL) = (status IN ('ready', 'submitted', 'accepted', 'rejected'))",
            name="output_file_present",
        ),
        _CK("output_file_id IS NULL OR output_file_id ~ '^[^:/\\\\[:space:]]+$'", name="output_file_id_valid"),
        _CK(
            "(submitted_by_staff_profile_id IS NOT NULL) = (status IN ('submitted', 'accepted', 'rejected'))",
            name="submitter_present",
        ),
        _CK(
            "(submitted_at IS NOT NULL) = (status IN ('submitted', 'accepted', 'rejected'))",
            name="submitted_at_present",
        ),
        _CK("submitted_at IS NULL OR submitted_at >= created_at", name="submitted_at_valid"),
        _CK(
            "authority_reference IS NULL OR status IN ('submitted', 'accepted', 'rejected')",
            name="authority_reference_allowed",
        ),
        _CK(f"authority_reference IS NULL OR {_label('authority_reference', 100)}", name="authority_reference_valid"),
        _CK("(rejection_note IS NOT NULL) = (status = 'rejected')", name="rejection_note_present"),
        _CK(f"rejection_note IS NULL OR {_label('rejection_note', 1000)}", name="rejection_note_valid"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
        sa.Index("ix_statutory_return_runs_pack", "tenant_id", "pack_id", "id"),
    )
    institution_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    pack_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("statutory_return_packs.id"))
    client_id: Mapped[UUID] = mapped_column(sa.Uuid())
    period_label: Mapped[str] = mapped_column(sa.String(40))
    status: Mapped[str] = mapped_column(sa.String(11))
    prepared_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    error_count: Mapped[int] = mapped_column(sa.Integer())
    warning_count: Mapped[int] = mapped_column(sa.Integer())
    output_file_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    submitted_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    submitted_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    authority_reference: Mapped[str | None] = mapped_column(sa.String(100))
    rejection_note: Mapped[str | None] = mapped_column(sa.String(1000))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.text("now()"))


class StatutoryReturnIssue(StaffRow, Base):
    __tablename__ = "statutory_return_issues"
    __table_args__ = (
        _ref("run_id", "statutory_return_runs"),
        _ref("resolved_by_staff_profile_id", "role_profiles"),
        _CK("severity IN ('error', 'warning')", name="severity_valid"),
        _CK("kind IN ('missing', 'invalid', 'inconsistent')", name="kind_valid"),
        _CK("field_key ~ '^[a-z][a-z0-9_]{1,60}$'", name="field_key_valid"),
        _CK("(record_entity IS NOT NULL) = (record_id IS NOT NULL)", name="record_ref_pair"),
        _CK(
            "record_entity IS NULL OR record_entity IN ('learner', 'staff', 'institution', 'course', 'other')",
            name="record_entity_valid",
        ),
        _CK("record_id IS NULL OR length(record_id) BETWEEN 1 AND 128", name="record_id_valid"),
        _CK(_label("message", 500), name="message_valid"),
        _CK("(resolved_by_staff_profile_id IS NOT NULL) = (resolved_at IS NOT NULL)", name="resolved_pair"),
        _CK("resolved_at IS NULL OR resolved_at >= created_at", name="resolved_at_valid"),
        sa.Index("ix_statutory_return_issues_run", "tenant_id", "run_id", "id"),
    )
    run_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    severity: Mapped[str] = mapped_column(sa.String(7))
    kind: Mapped[str] = mapped_column(sa.String(12))
    field_key: Mapped[str] = mapped_column(sa.String(61))
    record_entity: Mapped[str | None] = mapped_column(sa.String(11))
    record_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    message: Mapped[str] = mapped_column(sa.String(500))
    resolved_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    resolved_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))

    @property
    def record_ref(self) -> dict[str, str] | None:
        if self.record_entity is None or self.record_id is None:
            return None
        return {"entity": self.record_entity, "id": self.record_id}


class ArchiveRecord(StaffRow, Base):
    __tablename__ = "archive_records"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_archive_records_ref_tenant"),
        _CK(
            "kind IN ('transcript', 'certificate', 'register', 'statutory_return', 'staff_record', 'minutes', 'other')",
            name="kind_valid",
        ),
        _CK(_label("title", 200), name="title_valid"),
        _CK("(subject_entity IS NOT NULL) = (subject_id IS NOT NULL)", name="subject_pair"),
        _CK(
            "subject_entity IS NULL OR subject_entity IN ('learner', 'staff', 'institution', 'course', 'other')",
            name="subject_entity_valid",
        ),
        _CK("subject_id IS NULL OR length(subject_id) BETWEEN 1 AND 128", name="subject_id_valid"),
        _CK("source_module ~ '^[MP](0[1-9]|[1-9][0-9])$'", name="source_module_valid"),
        _CK("current_version >= 1", name="current_version_valid"),
        _CK("retention_state IN ('active', 'archived', 'crypto_shredded')", name="retention_state_valid"),
        _CK("(legal_hold_note IS NOT NULL) = legal_hold", name="legal_hold_note_present"),
        _CK(f"legal_hold_note IS NULL OR {_label('legal_hold_note', 300)}", name="legal_hold_note_valid"),
        _CK("retention_state <> 'crypto_shredded' OR NOT legal_hold", name="crypto_shredded_no_hold"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
    )
    institution_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(sa.String(16))
    title: Mapped[str] = mapped_column(sa.String(200))
    subject_entity: Mapped[str | None] = mapped_column(sa.String(11))
    subject_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    source_module: Mapped[str] = mapped_column(sa.String(3))
    current_version: Mapped[int] = mapped_column(sa.Integer())
    retention_state: Mapped[str] = mapped_column(sa.String(15))
    retain_until: Mapped[date | None] = mapped_column(sa.Date())
    legal_hold: Mapped[bool] = mapped_column(sa.Boolean())
    legal_hold_note: Mapped[str | None] = mapped_column(sa.String(300))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.text("now()"))

    @property
    def subject(self) -> dict[str, str] | None:
        if self.subject_entity is None or self.subject_id is None:
            return None
        return {"entity": self.subject_entity, "id": self.subject_id}


class ArchiveRecordVersion(StaffRow, Base):
    __tablename__ = "archive_record_versions"
    __table_args__ = (
        _ref("record_id", "archive_records"),
        _ref("recorded_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("tenant_id", "record_id", "version", name="uq_archive_record_versions_record_version"),
        _CK("version >= 1", name="version_valid"),
        _CK("file_id ~ '^[^:/\\\\[:space:]]+$'", name="file_id_valid"),
        _CK("sha256 ~ '^[a-f0-9]{64}$'", name="sha256_valid"),
        _CK("size_bytes BETWEEN 1 AND 1073741824", name="size_bytes_valid"),
        _CK(_label("media_type", 100), name="media_type_valid"),
        _CK("reason IN ('initial', 'correction', 'reissue')", name="reason_valid"),
        _CK(f"correction_note IS NULL OR {_label('correction_note', 500)}", name="correction_note_valid"),
        _CK("(reason = 'initial') = (version = 1)", name="initial_version_one"),
        _CK("reason = 'initial' OR correction_note IS NOT NULL", name="correction_note_required"),
        _CK(
            "(version = 1 AND supersedes_version IS NULL) "
            "OR (version > 1 AND supersedes_version IS NOT NULL AND supersedes_version = version - 1)",
            name="supersedes_version_valid",
        ),
        sa.Index("ix_archive_record_versions_record", "tenant_id", "record_id", "id"),
    )
    record_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    version: Mapped[int] = mapped_column(sa.Integer())
    file_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    sha256: Mapped[str] = mapped_column(sa.String(64))
    size_bytes: Mapped[int] = mapped_column(sa.Integer())
    media_type: Mapped[str] = mapped_column(sa.String(100))
    reason: Mapped[str] = mapped_column(sa.String(10))
    correction_note: Mapped[str | None] = mapped_column(sa.String(500))
    supersedes_version: Mapped[int | None] = mapped_column(sa.Integer())
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
