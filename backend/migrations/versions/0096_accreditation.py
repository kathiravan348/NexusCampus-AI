"""M72 accreditation frameworks, criteria, evidence links and self-study reports (NEX-455).

Frameworks are global (`tenant_id IS NULL`) or tenant-defined: every tenant reads global rows and its own; `nexus_app`
can only read them. Criteria have no `tenant_id` (as the contract) and are visible when their framework is (an
`EXISTS` that applies the framework policy). Evidence links and self-study reports are tenant-owned with
`tenant_isolation`. Sections are a `jsonb` array checked by `m72_valid_sections`. All four tables ENABLE + FORCE RLS.
`nexus_app`: SELECT on all, INSERT + UPDATE on evidence links, UPDATE on reports; no DELETE.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

revision: str = "0096_accreditation"
down_revision: str | None = "0095_research_outputs"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ID_LENGTH = 128
_TABLES = (
    "accreditation_frameworks",
    "accreditation_criteria",
    "accreditation_evidence_links",
    "accreditation_self_study_reports",
)
_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)
_FILE_ID = "~ '^[^:/\\\\[:space:]]+$'"
_INSTANT = "'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\\.[0-9]+)?)?Z$'"
_CURRENT = "current_setting('app.tenant_id', true)"
_DECIDED = "(status IN ('approved', 'submitted'))"


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def _check(table: str, name: str, condition: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(condition, name=op.f(f"ck_{table}_{name}"))


def _ref(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    name = op.f(f"fk_{table}_{column}_tenant_id_{target}")
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"], name=name)


def _timestamps() -> list[sa.Column[object]]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    ]


def upgrade() -> None:
    op.execute("""
        CREATE FUNCTION m72_valid_types(types text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
            SELECT array_ndims(types) = 1 AND array_lower(types, 1) = 1
                AND cardinality(types) BETWEEN 1 AND 8
                AND (SELECT count(DISTINCT item) = cardinality(types) FROM unnest(types) AS item)
                AND NOT EXISTS (
                    SELECT 1 FROM unnest(types) AS item
                    WHERE item IS NULL OR item NOT IN ('ey', 'k12', 'he', 'voc', 'tp', 'sk', 'onl', 'grp')
                )
        $$
        """)
    body = _label("(item->>'body')", 20000)
    op.execute(f"""
        CREATE FUNCTION m72_valid_sections(sections jsonb) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
            SELECT CASE WHEN jsonb_typeof(sections) = 'array' AND jsonb_array_length(sections) BETWEEN 1 AND 100
            THEN NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(sections) AS item
                    WHERE jsonb_typeof(item) <> 'object'
                        OR NOT (item ?& ARRAY['criterionId', 'body', 'aiDrafted', 'reviewedByStaffProfileId',
                                              'reviewedAt'])
                        OR item - ARRAY['criterionId', 'body', 'aiDrafted', 'reviewedByStaffProfileId',
                                        'reviewedAt'] <> '{{}}'::jsonb
                        OR jsonb_typeof(item->'criterionId') <> 'string'
                        OR length(item->>'criterionId') NOT BETWEEN 1 AND 128
                        OR jsonb_typeof(item->'body') <> 'string'
                        OR NOT ({body})
                        OR jsonb_typeof(item->'aiDrafted') <> 'boolean'
                        OR jsonb_typeof(item->'reviewedByStaffProfileId') NOT IN ('string', 'null')
                        OR length(coalesce(item->>'reviewedByStaffProfileId', 'x')) NOT BETWEEN 1 AND 128
                        OR jsonb_typeof(item->'reviewedAt') NOT IN ('string', 'null')
                        OR coalesce(item->>'reviewedAt', '2000-01-01T00:00Z') !~ {_INSTANT}
                        OR (jsonb_typeof(item->'reviewedByStaffProfileId') = 'null')
                            <> (jsonb_typeof(item->'reviewedAt') = 'null')
                )
                AND (SELECT count(DISTINCT item->>'criterionId') = jsonb_array_length(sections)
                     FROM jsonb_array_elements(sections) AS item)
            ELSE false END
        $$
        """)
    op.execute("""
        CREATE FUNCTION m72_sections_reviewed(sections jsonb) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
            SELECT NOT EXISTS (
                SELECT 1 FROM jsonb_array_elements(sections) AS item
                WHERE item->'aiDrafted' = 'true'::jsonb AND jsonb_typeof(item->'reviewedByStaffProfileId') = 'null'
            )
        $$
        """)

    table = "accreditation_frameworks"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=True),
        sa.Column("code", sa.String(32), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("authority", sa.String(200), nullable=False),
        sa.Column("country", sa.String(2), nullable=True),
        sa.Column("institution_types", ARRAY(sa.Text()), nullable=False),
        sa.Column("version", sa.String(20), nullable=False),
        sa.Column("status", sa.String(7), nullable=False),
        sa.Column("demo", sa.Boolean(), nullable=False),
        *_timestamps(),
        _check(table, "code_valid", "code ~ '^[A-Z0-9][A-Z0-9-]{1,31}$'"),
        _check(table, "name_valid", _label("name", 200)),
        _check(table, "authority_valid", _label("authority", 200)),
        _check(table, "country_valid", "country IS NULL OR country ~ '^[A-Z]{2}$'"),
        _check(table, "institution_types_valid", "m72_valid_types(institution_types)"),
        _check(table, "version_valid", _label("version", 20)),
        _check(table, "status_valid", "status IN ('draft', 'active', 'retired')"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
    )

    table = "accreditation_criteria"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("framework_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("parent_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("code", sa.String(32), nullable=False),
        sa.Column("title", sa.String(300), nullable=False),
        sa.Column("description", sa.String(2000), nullable=True),
        sa.Column("weight", sa.Numeric(5, 2, asdecimal=False), nullable=True),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        *_timestamps(),
        sa.ForeignKeyConstraint(
            ["framework_id"], ["accreditation_frameworks.id"], name=op.f(f"fk_{table}_framework_id")
        ),
        sa.UniqueConstraint("id", "framework_id", name="uq_accreditation_criteria_ref_framework"),
        sa.UniqueConstraint("framework_id", "code", name="uq_accreditation_criteria_code"),
        sa.ForeignKeyConstraint(
            ["parent_id", "framework_id"],
            ["accreditation_criteria.id", "accreditation_criteria.framework_id"],
            name=op.f(f"fk_{table}_parent_id_framework_id"),
        ),
        _check(table, "code_valid", "code ~ '^[A-Za-z0-9][A-Za-z0-9.-]{0,31}$'"),
        _check(table, "title_valid", _label("title", 300)),
        _check(table, "description_valid", f"description IS NULL OR ({_label('description', 2000)})"),
        _check(table, "weight_valid", "weight IS NULL OR weight BETWEEN 0 AND 100"),
        _check(table, "sort_order_valid", "sort_order BETWEEN 0 AND 9999"),
        _check(table, "parent_not_self", "parent_id IS NULL OR parent_id <> id"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
    )
    op.create_index("ix_accreditation_criteria_framework", table, ["framework_id", "sort_order", "id"])

    table = "accreditation_evidence_links"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("institution_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("criterion_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("client_id", sa.Uuid(), nullable=True),
        sa.Column("source_module", sa.String(3), nullable=False),
        sa.Column("source_entity", sa.String(41), nullable=True),
        sa.Column("source_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("file_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("summary", sa.String(500), nullable=False),
        sa.Column("ai_suggested", sa.Boolean(), nullable=False),
        sa.Column("status", sa.String(8), nullable=False),
        sa.Column("reviewed_by_staff_profile_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamps(),
        _ref(table, "institution_id", "institutions"),
        _ref(table, "reviewed_by_staff_profile_id", "role_profiles"),
        sa.ForeignKeyConstraint(["criterion_id"], ["accreditation_criteria.id"], name=op.f(f"fk_{table}_criterion_id")),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_accreditation_evidence_links_client"),
        _check(table, "source_module_valid", "source_module ~ '^[MP](0[1-9]|[1-9][0-9])$'"),
        _check(table, "source_entity_valid", "source_entity IS NULL OR source_entity ~ '^[a-z][a-z0-9_]{1,40}$'"),
        _check(table, "source_ref_together", "(source_entity IS NULL) = (source_id IS NULL)"),
        _check(table, "source_or_file", "source_id IS NOT NULL OR file_id IS NOT NULL"),
        _check(table, "file_id_valid", f"file_id IS NULL OR file_id {_FILE_ID}"),
        _check(table, "summary_valid", _label("summary", 500)),
        _check(table, "status_valid", "status IN ('proposed', 'accepted', 'rejected')"),
        _check(table, "reviewer_iff_decided", "(reviewed_by_staff_profile_id IS NOT NULL) = (status <> 'proposed')"),
        _check(table, "reviewed_at_iff_decided", "(reviewed_at IS NOT NULL) = (status <> 'proposed')"),
        _check(table, "reviewed_at_valid", "reviewed_at IS NULL OR reviewed_at >= created_at"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
    )
    op.create_index("ix_accreditation_evidence_links_criterion", table, ["tenant_id", "criterion_id", "id"])

    table = "accreditation_self_study_reports"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("institution_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("framework_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("cycle_label", sa.String(50), nullable=False),
        sa.Column("status", sa.String(9), nullable=False),
        sa.Column("sections", JSONB(), nullable=False),
        sa.Column("approved_by_staff_profile_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("output_file_id", sa.String(ID_LENGTH), nullable=True),
        *_timestamps(),
        _ref(table, "institution_id", "institutions"),
        _ref(table, "approved_by_staff_profile_id", "role_profiles"),
        sa.ForeignKeyConstraint(
            ["framework_id"], ["accreditation_frameworks.id"], name=op.f(f"fk_{table}_framework_id")
        ),
        _check(table, "cycle_label_valid", _label("cycle_label", 50)),
        _check(table, "status_valid", "status IN ('drafting', 'in_review', 'approved', 'submitted')"),
        _check(table, "sections_valid", "m72_valid_sections(sections)"),
        _check(table, "approver_iff_decided", f"(approved_by_staff_profile_id IS NOT NULL) = {_DECIDED}"),
        _check(table, "approved_at_iff_decided", f"(approved_at IS NOT NULL) = {_DECIDED}"),
        _check(table, "approved_at_valid", "approved_at IS NULL OR approved_at >= created_at"),
        _check(table, "submitted_at_iff_submitted", "(submitted_at IS NOT NULL) = (status = 'submitted')"),
        _check(table, "submitted_after_approved", "submitted_at IS NULL OR submitted_at >= approved_at"),
        _check(table, "output_iff_submitted", "(output_file_id IS NOT NULL) = (status = 'submitted')"),
        _check(table, "output_file_id_valid", f"output_file_id IS NULL OR output_file_id {_FILE_ID}"),
        _check(table, "ai_sections_reviewed", f"NOT {_DECIDED} OR m72_sections_reviewed(sections)"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
    )
    op.create_index("ix_accreditation_self_study_reports_framework", table, ["tenant_id", "framework_id", "id"])

    for table in _TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.create_index(op.f("ix_accreditation_frameworks_tenant_id"), "accreditation_frameworks", ["tenant_id"])
    op.execute(
        "CREATE POLICY tenant_isolation ON accreditation_frameworks "
        f"USING (tenant_id IS NULL OR tenant_id = {_CURRENT}) WITH CHECK (tenant_id = {_CURRENT})"
    )
    op.execute(
        "CREATE POLICY framework_visible ON accreditation_criteria USING (EXISTS ("
        "SELECT 1 FROM accreditation_frameworks AS framework WHERE framework.id = framework_id))"
    )
    for table in ("accreditation_evidence_links", "accreditation_self_study_reports"):
        op.create_index(op.f(f"ix_{table}_tenant_id"), table, ["tenant_id"])
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            f"USING (tenant_id = {_CURRENT}) WITH CHECK (tenant_id = {_CURRENT})"
        )
    op.execute("GRANT INSERT, UPDATE ON accreditation_evidence_links TO nexus_app")
    op.execute("GRANT UPDATE ON accreditation_self_study_reports TO nexus_app")


def downgrade() -> None:
    for table in reversed(_TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m72_sections_reviewed(jsonb)")
    op.execute("DROP FUNCTION m72_valid_sections(jsonb)")
    op.execute("DROP FUNCTION m72_valid_types(text[])")
