"""M71 research projects, grants and budget lines (NEX-454).

All three tables are tenant-owned with forced RLS and composite tenant foreign keys. The team is a `jsonb` array
checked by `m71_valid_team`; learner ids are a unique `text[]`. Money is `bigint` minor units in one ISO currency per
row. `nexus_app` has SELECT on all tables and INSERT + UPDATE on projects and grants (writes, NEX-489); no DELETE.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

revision: str = "0094_research"
down_revision: str | None = "0093_policies"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ID_LENGTH = 128
_TABLES = ("research_projects", "research_grants", "research_budget_lines")
_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)
_CURRENCY = "currency ~ '^[A-Z]{3}$'"
_AWARD = "(status IN ('awarded', 'closed'))"


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def _check(table: str, name: str, condition: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(condition, name=op.f(f"ck_{table}_{name}"))


def _ref(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    name = op.f(f"fk_{table}_{column}_tenant_id_{target}")
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"], name=name)


def _base() -> list[sa.Column[object]]:
    return [
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
    ]


def _timestamps() -> list[sa.Column[object]]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    ]


def upgrade() -> None:
    op.execute("""
        CREATE FUNCTION m71_valid_team(team jsonb) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
            SELECT CASE WHEN jsonb_typeof(team) = 'array' AND jsonb_array_length(team) BETWEEN 1 AND 30
            THEN NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(team) AS item
                    WHERE jsonb_typeof(item) <> 'object'
                        OR NOT (item ?& ARRAY['staffProfileId', 'role'])
                        OR item - ARRAY['staffProfileId', 'role'] <> '{}'::jsonb
                        OR jsonb_typeof(item->'staffProfileId') <> 'string'
                        OR length(item->>'staffProfileId') NOT BETWEEN 1 AND 128
                        OR jsonb_typeof(item->'role') <> 'string'
                        OR (item->>'role') NOT IN
                            ('principal_investigator', 'co_investigator', 'researcher', 'assistant')
                )
                AND (SELECT count(DISTINCT item->>'staffProfileId') = jsonb_array_length(team)
                     FROM jsonb_array_elements(team) AS item)
                AND (SELECT count(*) = 1 FROM jsonb_array_elements(team) AS item
                     WHERE item->>'role' = 'principal_investigator')
            ELSE false END
        $$
        """)
    op.execute("""
        CREATE FUNCTION m71_valid_ids(ids text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
            SELECT (cardinality(ids) = 0 OR (array_ndims(ids) = 1 AND array_lower(ids, 1) = 1))
                AND cardinality(ids) <= 30
                AND (SELECT count(DISTINCT item) = cardinality(ids) FROM unnest(ids) AS item)
                AND NOT EXISTS (
                    SELECT 1 FROM unnest(ids) AS item WHERE item IS NULL OR length(item) NOT BETWEEN 1 AND 128
                )
        $$
        """)

    table = "research_projects"
    op.create_table(
        table,
        *_base(),
        sa.Column("institution_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("code", sa.String(32), nullable=False),
        sa.Column("title", sa.String(300), nullable=False),
        sa.Column("summary", sa.String(2000), nullable=True),
        sa.Column("status", sa.String(9), nullable=False),
        sa.Column("start_on", sa.Date(), nullable=False),
        sa.Column("end_on", sa.Date(), nullable=True),
        sa.Column("team", JSONB(), nullable=False),
        sa.Column("learner_ids", ARRAY(sa.Text()), nullable=False),
        *_timestamps(),
        _ref(table, "institution_id", "institutions"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_research_projects_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_research_projects_client"),
        sa.UniqueConstraint("tenant_id", "code", name="uq_research_projects_code"),
        _check(table, "code_valid", "code ~ '^[A-Z0-9][A-Z0-9/-]{1,31}$'"),
        _check(table, "title_valid", _label("title", 300)),
        _check(table, "summary_valid", f"summary IS NULL OR ({_label('summary', 2000)})"),
        _check(table, "status_valid", "status IN ('proposed', 'active', 'completed', 'withdrawn')"),
        _check(table, "end_on_valid", "end_on IS NULL OR end_on >= start_on"),
        _check(table, "completed_has_end_on", "status <> 'completed' OR end_on IS NOT NULL"),
        _check(table, "team_valid", "m71_valid_team(team)"),
        _check(table, "learner_ids_valid", "m71_valid_ids(learner_ids)"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
    )

    table = "research_grants"
    op.create_table(
        table,
        *_base(),
        sa.Column("project_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("sponsor_name", sa.String(200), nullable=False),
        sa.Column("sponsor_reference", sa.String(100), nullable=True),
        sa.Column("provider_key", sa.String(41), nullable=True),
        sa.Column("status", sa.String(9), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("requested_amount", sa.BigInteger(), nullable=False),
        sa.Column("awarded_amount", sa.BigInteger(), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("awarded_on", sa.Date(), nullable=True),
        sa.Column("starts_on", sa.Date(), nullable=True),
        sa.Column("ends_on", sa.Date(), nullable=True),
        sa.Column("agreement_file_id", sa.String(ID_LENGTH), nullable=True),
        *_timestamps(),
        _ref(table, "project_id", "research_projects"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_research_grants_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_research_grants_client"),
        _check(table, "sponsor_name_valid", _label("sponsor_name", 200)),
        _check(table, "sponsor_reference_valid", f"sponsor_reference IS NULL OR ({_label('sponsor_reference', 100)})"),
        _check(table, "provider_key_valid", "provider_key IS NULL OR provider_key ~ '^[a-z][a-z0-9_]{1,40}$'"),
        _check(table, "status_valid", "status IN ('drafting', 'submitted', 'awarded', 'declined', 'closed')"),
        _check(table, "currency_valid", _CURRENCY),
        _check(table, "requested_amount_valid", "requested_amount >= 1"),
        _check(
            table, "awarded_amount_valid", "awarded_amount IS NULL OR awarded_amount BETWEEN 1 AND requested_amount"
        ),
        _check(table, "award_iff_awarded", f"(awarded_amount IS NOT NULL) = {_AWARD}"),
        _check(table, "awarded_on_iff_awarded", f"(awarded_on IS NOT NULL) = {_AWARD}"),
        _check(table, "starts_on_iff_awarded", f"(starts_on IS NOT NULL) = {_AWARD}"),
        _check(table, "ends_on_iff_awarded", f"(ends_on IS NOT NULL) = {_AWARD}"),
        _check(table, "ends_after_starts", "starts_on IS NULL OR ends_on IS NULL OR ends_on > starts_on"),
        _check(table, "submitted_iff_not_drafting", "(submitted_at IS NOT NULL) = (status <> 'drafting')"),
        _check(table, "submitted_at_valid", "submitted_at IS NULL OR submitted_at >= created_at"),
        _check(
            table, "agreement_file_id_valid", "agreement_file_id IS NULL OR agreement_file_id ~ '^[^:/\\\\[:space:]]+$'"
        ),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
    )
    op.create_index("ix_research_grants_project", table, ["tenant_id", "project_id", "id"])

    table = "research_budget_lines"
    op.create_table(
        table,
        *_base(),
        sa.Column("grant_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("category", sa.String(11), nullable=False),
        sa.Column("label", sa.String(200), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("budget_amount", sa.BigInteger(), nullable=False),
        sa.Column("spent_amount", sa.BigInteger(), nullable=False),
        *_timestamps(),
        _ref(table, "grant_id", "research_grants"),
        _check(
            table,
            "category_valid",
            "category IN ('staff', 'equipment', 'consumables', 'travel', 'overhead', 'other')",
        ),
        _check(table, "label_valid", _label("label", 200)),
        _check(table, "currency_valid", _CURRENCY),
        _check(table, "budget_amount_valid", "budget_amount >= 0"),
        _check(table, "spent_amount_valid", "spent_amount >= 0"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
    )
    op.create_index("ix_research_budget_lines_grant", table, ["tenant_id", "grant_id", "id"])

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
    op.execute("GRANT INSERT, UPDATE ON research_projects, research_grants TO nexus_app")


def downgrade() -> None:
    for table in reversed(_TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m71_valid_ids(text[])")
    op.execute("DROP FUNCTION m71_valid_team(jsonb)")
