"""M88 digital archive records and append-only (WORM) versions (NEX-483).

Both tables are tenant-owned with forced RLS. `archive_record_versions` is WORM: a BEFORE UPDATE OR DELETE
(and TRUNCATE) trigger refuses every change for every role (D185 rule 5). `nexus_app` has SELECT on both
tables and column-level UPDATE on the legal hold columns of `archive_records` only.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0091_archive"
down_revision: str | None = "0090_statutory_returns"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ID_LENGTH = 128
MAX_ARCHIVE_FILE_BYTES = 1_073_741_824
_TABLES = ("archive_records", "archive_record_versions")
_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def _check(table: str, name: str, condition: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(condition, name=op.f(f"ck_{table}_{name}"))


def _ref(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    name = op.f(f"fk_{table}_{column}_tenant_id_{target}")
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"], name=name)


def upgrade() -> None:
    table = "archive_records"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("institution_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("subject_entity", sa.String(11), nullable=True),
        sa.Column("subject_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("source_module", sa.String(3), nullable=False),
        sa.Column("current_version", sa.Integer(), nullable=False),
        sa.Column("retention_state", sa.String(15), nullable=False),
        sa.Column("retain_until", sa.Date(), nullable=True),
        sa.Column("legal_hold", sa.Boolean(), nullable=False),
        sa.Column("legal_hold_note", sa.String(300), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        _ref(table, "institution_id", "institutions"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_archive_records_ref_tenant"),
        _check(
            table,
            "kind_valid",
            "kind IN ('transcript', 'certificate', 'register', 'statutory_return', 'staff_record', 'minutes', 'other')",
        ),
        _check(table, "title_valid", _label("title", 200)),
        _check(table, "subject_pair", "(subject_entity IS NOT NULL) = (subject_id IS NOT NULL)"),
        _check(
            table,
            "subject_entity_valid",
            "subject_entity IS NULL OR subject_entity IN ('learner', 'staff', 'institution', 'course', 'other')",
        ),
        _check(table, "subject_id_valid", "subject_id IS NULL OR length(subject_id) BETWEEN 1 AND 128"),
        _check(table, "source_module_valid", "source_module ~ '^[MP](0[1-9]|[1-9][0-9])$'"),
        _check(table, "current_version_valid", "current_version >= 1"),
        _check(table, "retention_state_valid", "retention_state IN ('active', 'archived', 'crypto_shredded')"),
        _check(table, "legal_hold_note_present", "(legal_hold_note IS NOT NULL) = legal_hold"),
        _check(table, "legal_hold_note_valid", f"legal_hold_note IS NULL OR {_label('legal_hold_note', 300)}"),
        _check(table, "crypto_shredded_no_hold", "retention_state <> 'crypto_shredded' OR NOT legal_hold"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
    )

    table = "archive_record_versions"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("record_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("file_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("media_type", sa.String(100), nullable=False),
        sa.Column("reason", sa.String(10), nullable=False),
        sa.Column("correction_note", sa.String(500), nullable=True),
        sa.Column("supersedes_version", sa.Integer(), nullable=True),
        sa.Column("recorded_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        _ref(table, "record_id", "archive_records"),
        _ref(table, "recorded_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("tenant_id", "record_id", "version", name="uq_archive_record_versions_record_version"),
        _check(table, "version_valid", "version >= 1"),
        _check(table, "file_id_valid", "file_id ~ '^[^:/\\\\[:space:]]+$'"),
        _check(table, "sha256_valid", "sha256 ~ '^[a-f0-9]{64}$'"),
        _check(table, "size_bytes_valid", f"size_bytes BETWEEN 1 AND {MAX_ARCHIVE_FILE_BYTES}"),
        _check(table, "media_type_valid", _label("media_type", 100)),
        _check(table, "reason_valid", "reason IN ('initial', 'correction', 'reissue')"),
        _check(table, "correction_note_valid", f"correction_note IS NULL OR {_label('correction_note', 500)}"),
        _check(table, "initial_version_one", "(reason = 'initial') = (version = 1)"),
        _check(table, "correction_note_required", "reason = 'initial' OR correction_note IS NOT NULL"),
        _check(
            table,
            "supersedes_version_valid",
            "(version = 1 AND supersedes_version IS NULL) "
            "OR (version > 1 AND supersedes_version IS NOT NULL AND supersedes_version = version - 1)",
        ),
    )
    op.create_index("ix_archive_record_versions_record", table, ["tenant_id", "record_id", "id"])

    for table in _TABLES:
        op.create_index(op.f(f"ix_{table}_tenant_id"), table, ["tenant_id"])
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")

    op.execute("GRANT UPDATE (legal_hold, legal_hold_note, updated_at) ON archive_records TO nexus_app")

    op.execute("""
        CREATE FUNCTION m88_archive_versions_append_only() RETURNS trigger
        LANGUAGE plpgsql SET search_path TO pg_catalog
        AS $$
        BEGIN
            RAISE EXCEPTION 'archive_record_versions is append-only (% refused)', TG_OP
                USING ERRCODE = 'insufficient_privilege';
        END
        $$
        """)
    op.execute(
        "CREATE TRIGGER archive_record_versions_append_only BEFORE UPDATE OR DELETE ON archive_record_versions "
        "FOR EACH ROW EXECUTE FUNCTION m88_archive_versions_append_only()"
    )
    op.execute(
        "CREATE TRIGGER archive_record_versions_no_truncate BEFORE TRUNCATE ON archive_record_versions "
        "FOR EACH STATEMENT EXECUTE FUNCTION m88_archive_versions_append_only()"
    )


def downgrade() -> None:
    for table in reversed(_TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m88_archive_versions_append_only()")
