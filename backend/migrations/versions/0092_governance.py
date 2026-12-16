"""M90 governance bodies, meetings, resolutions, minutes and AI minutes summaries (NEX-453).

All five tables are tenant-owned with forced RLS and composite tenant foreign keys. JSONB members, agenda and action
items are checked in the database as the frozen `governance.ts` contract. `nexus_app` has SELECT on all tables,
INSERT + UPDATE on meetings, INSERT on resolutions and UPDATE on minutes and AI summaries (NEX-486); no DELETE.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0092_governance"
down_revision: str | None = "0091_archive"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ID_LENGTH = 128
_TABLES = (
    "governance_bodies",
    "governance_meetings",
    "governance_resolutions",
    "governance_minutes",
    "governance_minutes_ai_summaries",
)
_FUNCTIONS = (
    "m90_valid_members(jsonb)",
    "m90_voting_members(jsonb)",
    "m90_valid_agenda(jsonb)",
    "m90_valid_actions(jsonb)",
)
_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)
_FILE_ID = "~ '^[^:/\\\\[:space:]]+$'"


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


def _functions() -> None:
    op.execute("""
        CREATE FUNCTION m90_valid_members(members jsonb) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
            SELECT CASE WHEN jsonb_typeof(members) = 'array' AND jsonb_array_length(members) BETWEEN 1 AND 60
            THEN NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(members) AS item
                    WHERE jsonb_typeof(item) <> 'object'
                        OR NOT (item ?& ARRAY['staffProfileId', 'role'])
                        OR item - ARRAY['staffProfileId', 'role'] <> '{}'::jsonb
                        OR jsonb_typeof(item->'staffProfileId') <> 'string'
                        OR length(item->>'staffProfileId') NOT BETWEEN 1 AND 128
                        OR jsonb_typeof(item->'role') <> 'string'
                        OR (item->>'role') NOT IN ('chair', 'secretary', 'member', 'observer')
                )
                AND (SELECT count(DISTINCT item->>'staffProfileId') = jsonb_array_length(members)
                     FROM jsonb_array_elements(members) AS item)
                AND (SELECT count(*) = 1 FROM jsonb_array_elements(members) AS item WHERE item->>'role' = 'chair')
            ELSE false END
        $$
        """)
    op.execute("""
        CREATE FUNCTION m90_voting_members(members jsonb) RETURNS integer
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
            SELECT CASE WHEN jsonb_typeof(members) = 'array'
            THEN (SELECT count(*)::integer FROM jsonb_array_elements(members) AS item
                  WHERE item->>'role' IS DISTINCT FROM 'observer')
            ELSE 0 END
        $$
        """)
    title = _label("(item->>'title')", 200)
    op.execute(f"""
        CREATE FUNCTION m90_valid_agenda(agenda jsonb) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
            SELECT CASE WHEN jsonb_typeof(agenda) = 'array' AND jsonb_array_length(agenda) BETWEEN 1 AND 40
            THEN NOT EXISTS (
                SELECT 1 FROM jsonb_array_elements(agenda) WITH ORDINALITY AS entry(item, position)
                WHERE jsonb_typeof(item) <> 'object'
                    OR NOT (item ?& ARRAY['order', 'title', 'presenterStaffProfileId', 'paperFileIds'])
                    OR item - ARRAY['order', 'title', 'presenterStaffProfileId', 'paperFileIds'] <> '{{}}'::jsonb
                    OR jsonb_typeof(item->'order') <> 'number'
                    OR (item->'order') <> to_jsonb(position)
                    OR jsonb_typeof(item->'title') <> 'string'
                    OR NOT ({title})
                    OR jsonb_typeof(item->'presenterStaffProfileId') NOT IN ('string', 'null')
                    OR (jsonb_typeof(item->'presenterStaffProfileId') = 'string'
                        AND length(item->>'presenterStaffProfileId') NOT BETWEEN 1 AND 128)
                    OR jsonb_typeof(item->'paperFileIds') <> 'array'
                    OR jsonb_array_length(item->'paperFileIds') > 10
                    OR EXISTS (
                        SELECT 1 FROM jsonb_array_elements(item->'paperFileIds') AS file
                        WHERE jsonb_typeof(file) <> 'string' OR length(file #>> '{{}}') NOT BETWEEN 1 AND 128
                    )
                    OR (SELECT count(DISTINCT file) <> jsonb_array_length(item->'paperFileIds')
                        FROM jsonb_array_elements(item->'paperFileIds') AS file)
            )
            ELSE false END
        $$
        """)
    text = _label("(item->>'text')", 300)
    op.execute(f"""
        CREATE FUNCTION m90_valid_actions(actions jsonb) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
            SELECT CASE WHEN jsonb_typeof(actions) = 'array' AND jsonb_array_length(actions) <= 20
            THEN NOT EXISTS (
                SELECT 1 FROM jsonb_array_elements(actions) AS item
                WHERE jsonb_typeof(item) <> 'object'
                    OR NOT (item ?& ARRAY['text', 'ownerStaffProfileId', 'dueOn'])
                    OR item - ARRAY['text', 'ownerStaffProfileId', 'dueOn'] <> '{{}}'::jsonb
                    OR jsonb_typeof(item->'text') <> 'string'
                    OR NOT ({text})
                    OR jsonb_typeof(item->'ownerStaffProfileId') NOT IN ('string', 'null')
                    OR (jsonb_typeof(item->'ownerStaffProfileId') = 'string'
                        AND length(item->>'ownerStaffProfileId') NOT BETWEEN 1 AND 128)
                    OR jsonb_typeof(item->'dueOn') NOT IN ('string', 'null')
                    OR (jsonb_typeof(item->'dueOn') = 'string'
                        AND (item->>'dueOn') !~ '^[0-9]{{4}}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$')
            )
            ELSE false END
        $$
        """)


def upgrade() -> None:
    _functions()

    table = "governance_bodies"
    op.create_table(
        table,
        *_base(),
        sa.Column("institution_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("kind", sa.String(15), nullable=False),
        sa.Column("parent_body_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("members", JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("quorum", sa.Integer(), nullable=False),
        *_timestamps(),
        _ref(table, "institution_id", "institutions"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_governance_bodies_ref_tenant"),
        _ref(table, "parent_body_id", "governance_bodies"),
        _check(table, "name_valid", _label("name", 200)),
        _check(table, "kind_valid", "kind IN ('governing_board', 'academic_senate', 'committee', 'sub_committee')"),
        _check(table, "parent_iff_sub_committee", "(parent_body_id IS NOT NULL) = (kind = 'sub_committee')"),
        _check(table, "parent_not_self", "parent_body_id IS NULL OR parent_body_id <> id"),
        _check(table, "members_valid", "m90_valid_members(members)"),
        _check(table, "quorum_valid", "quorum >= 1 AND quorum <= m90_voting_members(members)"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
    )

    table = "governance_meetings"
    op.create_table(
        table,
        *_base(),
        sa.Column("body_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("location", sa.String(200), nullable=True),
        sa.Column("agenda", JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("status", sa.String(9), nullable=False),
        sa.Column("pack_file_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("cancel_reason", sa.String(300), nullable=True),
        *_timestamps(),
        _ref(table, "body_id", "governance_bodies"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_governance_meetings_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_governance_meetings_tenant_client"),
        _check(table, "title_valid", _label("title", 200)),
        _check(table, "ends_after_starts", "ends_at > starts_at"),
        _check(table, "within_twelve_hours", "ends_at - starts_at <= interval '12 hours'"),
        _check(table, "location_valid", f"location IS NULL OR {_label('location', 200)}"),
        _check(table, "agenda_valid", "m90_valid_agenda(agenda)"),
        _check(table, "status_valid", "status IN ('scheduled', 'held', 'cancelled')"),
        _check(table, "pack_file_id_valid", f"pack_file_id IS NULL OR pack_file_id {_FILE_ID}"),
        _check(table, "cancel_reason_iff_cancelled", "(cancel_reason IS NOT NULL) = (status = 'cancelled')"),
        _check(table, "cancel_reason_valid", f"cancel_reason IS NULL OR {_label('cancel_reason', 300)}"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
    )
    op.create_index("ix_governance_meetings_body", table, ["tenant_id", "body_id", "id"])

    table = "governance_resolutions"
    op.create_table(
        table,
        *_base(),
        sa.Column("meeting_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("agenda_order", sa.Integer(), nullable=False),
        sa.Column("number", sa.String(31), nullable=False),
        sa.Column("text", sa.String(2000), nullable=False),
        sa.Column("votes_for", sa.Integer(), nullable=False),
        sa.Column("votes_against", sa.Integer(), nullable=False),
        sa.Column("abstentions", sa.Integer(), nullable=False),
        sa.Column("outcome", sa.String(8), nullable=False),
        sa.Column("recorded_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        *_timestamps(),
        _ref(table, "meeting_id", "governance_meetings"),
        _ref(table, "recorded_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_governance_resolutions_tenant_client"),
        sa.UniqueConstraint("tenant_id", "number", name="uq_governance_resolutions_tenant_number"),
        _check(table, "agenda_order_valid", "agenda_order >= 1"),
        _check(table, "number_valid", "number ~ '^[A-Z0-9][A-Z0-9/-]{1,30}$'"),
        _check(table, "text_valid", _label("text", 2000)),
        _check(table, "votes_valid", "votes_for >= 0 AND votes_against >= 0 AND abstentions >= 0"),
        _check(table, "outcome_valid", "outcome IN ('passed', 'rejected', 'deferred')"),
        _check(table, "passed_votes", "outcome <> 'passed' OR votes_for > votes_against"),
        _check(table, "rejected_votes", "outcome <> 'rejected' OR votes_for <= votes_against"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
    )
    op.create_index("ix_governance_resolutions_meeting", table, ["tenant_id", "meeting_id", "id"])

    table = "governance_minutes"
    op.create_table(
        table,
        *_base(),
        sa.Column("meeting_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("file_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("status", sa.String(8), nullable=False),
        sa.Column("approved_by_staff_profile_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamps(),
        _ref(table, "meeting_id", "governance_meetings"),
        _ref(table, "approved_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_governance_minutes_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "meeting_id", "version", name="uq_governance_minutes_meeting_version"),
        _check(table, "version_valid", "version >= 1"),
        _check(table, "file_id_valid", f"file_id {_FILE_ID}"),
        _check(table, "status_valid", "status IN ('draft', 'approved')"),
        _check(table, "approver_iff_approved", "(approved_by_staff_profile_id IS NOT NULL) = (status = 'approved')"),
        _check(table, "approved_at_iff_approved", "(approved_at IS NOT NULL) = (status = 'approved')"),
        _check(table, "approved_at_valid", "approved_at IS NULL OR approved_at >= created_at"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
    )
    op.create_index("ix_governance_minutes_meeting", table, ["tenant_id", "meeting_id", "id"])

    table = "governance_minutes_ai_summaries"
    op.create_table(
        table,
        *_base(),
        sa.Column("minutes_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("ai_generated", sa.Boolean(), nullable=False),
        sa.Column("summary", sa.String(2000), nullable=False),
        sa.Column("action_items", JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("decision", sa.String(8), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        _ref(table, "minutes_id", "governance_minutes"),
        _ref(table, "decided_by_staff_profile_id", "role_profiles"),
        _check(table, "ai_generated_true", "ai_generated"),
        _check(table, "summary_valid", _label("summary", 2000)),
        _check(table, "action_items_valid", "m90_valid_actions(action_items)"),
        _check(table, "decision_valid", "decision IN ('pending', 'accepted', 'edited', 'rejected')"),
        _check(table, "decider_iff_decided", "(decided_by_staff_profile_id IS NOT NULL) = (decision <> 'pending')"),
        _check(table, "decided_at_iff_decided", "(decided_at IS NOT NULL) = (decision <> 'pending')"),
        _check(table, "decided_at_valid", "decided_at IS NULL OR decided_at >= created_at"),
    )
    op.create_index("ix_governance_minutes_ai_summaries_minutes", table, ["tenant_id", "minutes_id", "id"])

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
    op.execute("GRANT INSERT, UPDATE ON governance_meetings TO nexus_app")
    op.execute("GRANT INSERT ON governance_resolutions TO nexus_app")
    op.execute("GRANT UPDATE ON governance_minutes TO nexus_app")
    op.execute("GRANT UPDATE ON governance_minutes_ai_summaries TO nexus_app")


def downgrade() -> None:
    for table in reversed(_TABLES):
        op.drop_table(table)
    for function in _FUNCTIONS:
        op.execute(f"DROP FUNCTION {function}")
