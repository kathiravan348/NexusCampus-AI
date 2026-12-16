"""M88 statutory return packs (global), return runs and validation issues (NEX-452).

Packs are global without tenant_id (D176 rule 2, D185); runs and issues are tenant-owned with forced RLS.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

revision: str = "0090_statutory_returns"
down_revision: str | None = "0089_aid_awards"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ID_LENGTH = 128
_TENANT_TABLES = ("statutory_return_runs", "statutory_return_issues")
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
    op.execute("""
        CREATE FUNCTION m88_valid_institution_types(types text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
            SELECT array_ndims(types) = 1
                AND array_lower(types, 1) = 1
                AND cardinality(types) BETWEEN 1 AND 8
                AND (SELECT count(DISTINCT item) = cardinality(types) FROM unnest(types) AS item)
                AND NOT EXISTS (
                    SELECT 1 FROM unnest(types) AS item
                    WHERE item NOT IN ('ey', 'k12', 'he', 'voc', 'tp', 'sk', 'onl', 'grp')
                )
        $$
        """)
    label_check = _label("(item->>'label')", 200)
    op.execute(f"""
        CREATE FUNCTION m88_valid_fields(fields jsonb) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
            SELECT CASE WHEN jsonb_typeof(fields) = 'array'
                AND jsonb_array_length(fields) BETWEEN 1 AND 300
            THEN
                (SELECT count(DISTINCT item->>'key') = jsonb_array_length(fields)
                 FROM jsonb_array_elements(fields) AS item)
                AND NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(fields) AS item
                    WHERE jsonb_typeof(item) <> 'object'
                        OR NOT (item ?& ARRAY['key', 'label', 'required', 'sourceModule'])
                        OR item - ARRAY['key', 'label', 'required', 'sourceModule'] <> '{{}}'::jsonb
                        OR jsonb_typeof(item->'key') <> 'string'
                        OR (item->>'key') !~ '^[a-z][a-z0-9_]{{1,60}}$'
                        OR jsonb_typeof(item->'label') <> 'string'
                        OR NOT ({label_check})
                        OR jsonb_typeof(item->'required') <> 'boolean'
                        OR jsonb_typeof(item->'sourceModule') <> 'string'
                        OR (item->>'sourceModule') !~ '^[MP](0[1-9]|[1-9][0-9])$'
                )
            ELSE false END
        $$
        """)

    table = "statutory_return_packs"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("code", sa.String(40), nullable=False),
        sa.Column("country_code", sa.String(2), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("authority", sa.String(200), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("effective_from", sa.Date(), nullable=False),
        sa.Column("effective_to", sa.Date(), nullable=True),
        sa.Column("institution_types", ARRAY(sa.Text()), nullable=False),
        sa.Column("fields", JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("source", sa.String(500), nullable=False),
        sa.Column("demo", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.UniqueConstraint("code", "version", name="uq_statutory_return_packs_code_version"),
        _check(table, "code_valid", "code ~ '^[A-Z0-9-]{2,40}$'"),
        _check(table, "country_code_valid", "country_code ~ '^[A-Z]{2}$'"),
        _check(table, "name_valid", _label("name", 200)),
        _check(table, "authority_valid", _label("authority", 200)),
        _check(table, "version_valid", "version >= 1"),
        _check(table, "dates_valid", "effective_to IS NULL OR effective_to > effective_from"),
        _check(table, "institution_types_valid", "m88_valid_institution_types(institution_types)"),
        _check(table, "fields_valid", "m88_valid_fields(fields)"),
        _check(table, "source_valid", _label("source", 500)),
    )

    table = "statutory_return_runs"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("institution_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("pack_id", sa.String(ID_LENGTH), sa.ForeignKey("statutory_return_packs.id"), nullable=False),
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("period_label", sa.String(40), nullable=False),
        sa.Column("status", sa.String(11), nullable=False),
        sa.Column("prepared_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("error_count", sa.Integer(), nullable=False),
        sa.Column("warning_count", sa.Integer(), nullable=False),
        sa.Column("output_file_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("submitted_by_staff_profile_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("authority_reference", sa.String(100), nullable=True),
        sa.Column("rejection_note", sa.String(1000), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        _ref(table, "institution_id", "institutions"),
        _ref(table, "prepared_by_staff_profile_id", "role_profiles"),
        _ref(table, "submitted_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_statutory_return_runs_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_statutory_return_runs_tenant_client"),
        _check(table, "period_label_valid", _label("period_label", 40)),
        _check(
            table,
            "status_valid",
            "status IN ('draft', 'validating', 'needs_fixes', 'ready', 'submitted', 'accepted', 'rejected')",
        ),
        _check(table, "counts_valid", "error_count >= 0 AND warning_count >= 0"),
        _check(table, "ready_zero_errors", "status <> 'ready' OR error_count = 0"),
        _check(
            table,
            "output_file_present",
            "(output_file_id IS NOT NULL) = (status IN ('ready', 'submitted', 'accepted', 'rejected'))",
        ),
        _check(table, "output_file_id_valid", "output_file_id IS NULL OR output_file_id ~ '^[^:/\\\\[:space:]]+$'"),
        _check(
            table,
            "submitter_present",
            "(submitted_by_staff_profile_id IS NOT NULL) = (status IN ('submitted', 'accepted', 'rejected'))",
        ),
        _check(
            table,
            "submitted_at_present",
            "(submitted_at IS NOT NULL) = (status IN ('submitted', 'accepted', 'rejected'))",
        ),
        _check(table, "submitted_at_valid", "submitted_at IS NULL OR submitted_at >= created_at"),
        _check(
            table,
            "authority_reference_allowed",
            "authority_reference IS NULL OR status IN ('submitted', 'accepted', 'rejected')",
        ),
        _check(
            table,
            "authority_reference_valid",
            f"authority_reference IS NULL OR {_label('authority_reference', 100)}",
        ),
        _check(table, "rejection_note_present", "(rejection_note IS NOT NULL) = (status = 'rejected')"),
        _check(table, "rejection_note_valid", f"rejection_note IS NULL OR {_label('rejection_note', 1000)}"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
    )
    op.create_index("ix_statutory_return_runs_pack", table, ["tenant_id", "pack_id", "id"])

    table = "statutory_return_issues"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("run_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("severity", sa.String(7), nullable=False),
        sa.Column("kind", sa.String(12), nullable=False),
        sa.Column("field_key", sa.String(61), nullable=False),
        sa.Column("record_entity", sa.String(11), nullable=True),
        sa.Column("record_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("message", sa.String(500), nullable=False),
        sa.Column("resolved_by_staff_profile_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        _ref(table, "run_id", "statutory_return_runs"),
        _ref(table, "resolved_by_staff_profile_id", "role_profiles"),
        _check(table, "severity_valid", "severity IN ('error', 'warning')"),
        _check(table, "kind_valid", "kind IN ('missing', 'invalid', 'inconsistent')"),
        _check(table, "field_key_valid", "field_key ~ '^[a-z][a-z0-9_]{1,60}$'"),
        _check(table, "record_ref_pair", "(record_entity IS NOT NULL) = (record_id IS NOT NULL)"),
        _check(
            table,
            "record_entity_valid",
            "record_entity IS NULL OR record_entity IN ('learner', 'staff', 'institution', 'course', 'other')",
        ),
        _check(table, "record_id_valid", "record_id IS NULL OR length(record_id) BETWEEN 1 AND 128"),
        _check(table, "message_valid", _label("message", 500)),
        _check(table, "resolved_pair", "(resolved_by_staff_profile_id IS NOT NULL) = (resolved_at IS NOT NULL)"),
        _check(table, "resolved_at_valid", "resolved_at IS NULL OR resolved_at >= created_at"),
    )
    op.create_index("ix_statutory_return_issues_run", table, ["tenant_id", "run_id", "id"])

    op.execute("GRANT SELECT ON statutory_return_packs TO nexus_app")
    for table in _TENANT_TABLES:
        op.create_index(op.f(f"ix_{table}_tenant_id"), table, ["tenant_id"])
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute("GRANT INSERT, UPDATE ON statutory_return_runs TO nexus_app")


def downgrade() -> None:
    for table in reversed(_TENANT_TABLES):
        op.drop_table(table)
    op.drop_table("statutory_return_packs")
    op.execute("DROP FUNCTION m88_valid_fields(jsonb)")
    op.execute("DROP FUNCTION m88_valid_institution_types(text[])")
