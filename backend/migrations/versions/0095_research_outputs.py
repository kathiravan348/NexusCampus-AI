"""M71 research publications and ethics approvals (NEX-488).

Both tables are tenant-owned with forced RLS and composite tenant foreign keys. Publication authors are a `jsonb`
array checked by `m71_valid_authors` and served in stored order. Ethics approvals hold no participant names or
consent data (V-2). `nexus_app` has SELECT on both and UPDATE on ethics approvals (decisions, NEX-489); no DELETE.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0095_research_outputs"
down_revision: str | None = "0094_research"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ID_LENGTH = 128
_TABLES = ("research_publications", "research_ethics_approvals")
_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)
_FILE_ID = "~ '^[^:/\\\\[:space:]]+$'"
_VALIDITY = "(status IN ('approved', 'approved_with_conditions', 'expired'))"
_DECIDED = "(status IN ('approved', 'approved_with_conditions', 'expired', 'rejected'))"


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
    op.execute(f"""
        CREATE FUNCTION m71_valid_authors(authors jsonb) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
            SELECT CASE WHEN jsonb_typeof(authors) = 'array' AND jsonb_array_length(authors) BETWEEN 1 AND 50
            THEN NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(authors) AS item
                    WHERE jsonb_typeof(item) <> 'object'
                        OR NOT (item ?& ARRAY['order', 'staffProfileId', 'learnerId', 'externalName'])
                        OR item - ARRAY['order', 'staffProfileId', 'learnerId', 'externalName'] <> '{{}}'::jsonb
                        OR jsonb_typeof(item->'order') <> 'number'
                        OR (item->>'order') !~ '^[0-9]+$'
                        OR (item->>'order')::integer NOT BETWEEN 1 AND jsonb_array_length(authors)
                        OR jsonb_typeof(item->'staffProfileId') NOT IN ('string', 'null')
                        OR jsonb_typeof(item->'learnerId') NOT IN ('string', 'null')
                        OR jsonb_typeof(item->'externalName') NOT IN ('string', 'null')
                        OR length(coalesce(item->>'staffProfileId', 'x')) NOT BETWEEN 1 AND 128
                        OR length(coalesce(item->>'learnerId', 'x')) NOT BETWEEN 1 AND 128
                        OR (item->>'externalName' IS NOT NULL AND NOT (
                            {_label("(item->>'externalName')", 200)}
                        ))
                        OR num_nonnulls(item->>'staffProfileId', item->>'learnerId', item->>'externalName') <> 1
                )
                AND (SELECT count(DISTINCT item->'order') = jsonb_array_length(authors)
                     FROM jsonb_array_elements(authors) AS item)
                AND (SELECT count(DISTINCT item->>'staffProfileId') = count(item->>'staffProfileId')
                        AND count(DISTINCT item->>'learnerId') = count(item->>'learnerId')
                     FROM jsonb_array_elements(authors) AS item)
            ELSE false END
        $$
        """)

    table = "research_publications"
    op.create_table(
        table,
        *_base(),
        sa.Column("institution_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("project_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("title", sa.String(500), nullable=False),
        sa.Column("venue", sa.String(300), nullable=True),
        sa.Column("status", sa.String(9), nullable=False),
        sa.Column("doi", sa.String(220), nullable=True),
        sa.Column("published_on", sa.Date(), nullable=True),
        sa.Column("authors", JSONB(), nullable=False),
        sa.Column("file_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("open_access", sa.Boolean(), nullable=False),
        *_timestamps(),
        _ref(table, "institution_id", "institutions"),
        _ref(table, "project_id", "research_projects"),
        _check(
            table,
            "kind_valid",
            "kind IN ('journal_article', 'conference_paper', 'book', 'book_chapter', 'thesis', 'report', "
            "'dataset', 'other')",
        ),
        _check(table, "title_valid", _label("title", 500)),
        _check(table, "venue_valid", f"venue IS NULL OR ({_label('venue', 300)})"),
        _check(table, "status_valid", "status IN ('draft', 'submitted', 'accepted', 'published', 'rejected')"),
        _check(table, "doi_valid", "doi IS NULL OR doi ~ '^10\\.[0-9]{4,9}/[^[:space:]]{1,200}$'"),
        _check(table, "published_on_iff_published", "(published_on IS NOT NULL) = (status = 'published')"),
        _check(table, "authors_valid", "m71_valid_authors(authors)"),
        _check(table, "file_id_valid", f"file_id IS NULL OR file_id {_FILE_ID}"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
    )
    op.create_index("ix_research_publications_project", table, ["tenant_id", "project_id", "id"])

    table = "research_ethics_approvals"
    op.create_table(
        table,
        *_base(),
        sa.Column("project_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("committee_name", sa.String(200), nullable=False),
        sa.Column("reference", sa.String(100), nullable=True),
        sa.Column("risk_level", sa.String(8), nullable=False),
        sa.Column("involves_human_participants", sa.Boolean(), nullable=False),
        sa.Column("involves_minors", sa.Boolean(), nullable=False),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decided_by_staff_profile_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("conditions", sa.String(1000), nullable=True),
        sa.Column("valid_from", sa.Date(), nullable=True),
        sa.Column("valid_until", sa.Date(), nullable=True),
        sa.Column("decision_file_id", sa.String(ID_LENGTH), nullable=True),
        *_timestamps(),
        _ref(table, "project_id", "research_projects"),
        _ref(table, "decided_by_staff_profile_id", "role_profiles"),
        _check(table, "committee_name_valid", _label("committee_name", 200)),
        _check(table, "reference_valid", f"reference IS NULL OR ({_label('reference', 100)})"),
        _check(table, "risk_level_valid", "risk_level IN ('minimal', 'low', 'moderate', 'high')"),
        _check(
            table,
            "status_valid",
            "status IN ('draft', 'submitted', 'approved', 'approved_with_conditions', 'rejected', 'expired', "
            "'withdrawn')",
        ),
        _check(table, "minors_need_participants", "NOT involves_minors OR involves_human_participants"),
        _check(table, "submitted_iff_not_draft", "(submitted_at IS NOT NULL) = (status <> 'draft')"),
        _check(table, "decider_iff_decided", f"(decided_by_staff_profile_id IS NOT NULL) = {_DECIDED}"),
        _check(table, "decided_at_iff_decided", f"(decided_at IS NOT NULL) = {_DECIDED}"),
        _check(
            table,
            "conditions_iff_conditional",
            f"(conditions IS NOT NULL) = (status = 'approved_with_conditions') "
            f"AND (conditions IS NULL OR ({_label('conditions', 1000)}))",
        ),
        _check(table, "valid_from_iff_validity", f"(valid_from IS NOT NULL) = {_VALIDITY}"),
        _check(table, "valid_until_iff_validity", f"(valid_until IS NOT NULL) = {_VALIDITY}"),
        _check(
            table, "valid_until_after_from", "valid_from IS NULL OR valid_until IS NULL OR valid_until > valid_from"
        ),
        _check(table, "submitted_at_valid", "submitted_at IS NULL OR submitted_at >= created_at"),
        _check(table, "decided_at_valid", "decided_at IS NULL OR submitted_at IS NULL OR decided_at >= submitted_at"),
        _check(table, "decision_file_id_valid", f"decision_file_id IS NULL OR decision_file_id {_FILE_ID}"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
    )
    op.create_index("ix_research_ethics_approvals_project", table, ["tenant_id", "project_id", "id"])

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
    op.execute("GRANT UPDATE ON research_ethics_approvals TO nexus_app")


def downgrade() -> None:
    for table in reversed(_TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m71_valid_authors(jsonb)")
