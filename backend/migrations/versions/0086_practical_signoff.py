"""M89 practical competencies and log entries (NEX-477).

Revision ID: 0086_practical_signoff
Revises: 0085_lab_safety
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY

revision: str = "0086_practical_signoff"
down_revision: str | None = "0085_lab_safety"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

COMPETENCIES = "practical_competencies"
ENTRIES = "practical_log_entries"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _check(table: str, name: str, expression: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(expression, name=op.f(f"ck_{table}_{name}"))


def _trimmed(table: str, column: str) -> sa.CheckConstraint:
    return _check(table, f"{column}_valid", f"{column} <> '' AND {column} = btrim({column}, {_WHITESPACE})")


def _ref(table: str, column: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{table}.id", f"{table}.tenant_id"])


def _timestamps() -> tuple[sa.Column[object], sa.Column[object]]:
    return (
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )


def upgrade() -> None:
    op.execute(r"""
        CREATE FUNCTION public.m89_evidence_ids_valid(file_ids text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog
        AS $$
            SELECT cardinality(file_ids) <= 5
                AND coalesce(array_ndims(file_ids), 1) = 1
                AND (SELECT count(DISTINCT file_id) = cardinality(file_ids)
                     FROM unnest(file_ids) AS ids(file_id)
                     WHERE char_length(file_id) BETWEEN 1 AND 128 AND file_id !~ '[/@:\\]')
        $$
        """)
    op.create_table(
        COMPETENCIES,
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("institution_id", sa.String(128), nullable=False),
        sa.Column("code", sa.String(32), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("kind", sa.String(9), nullable=False),
        sa.Column("required_signoffs", sa.Integer(), nullable=False),
        sa.Column("required_hours", sa.Numeric(6, 1), nullable=True),
        sa.Column("active", sa.Boolean(), nullable=False),
        *_timestamps(),
        _ref("institutions", "institution_id"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_practical_competencies_ref_tenant"),
        _check(COMPETENCIES, "code_valid", "code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'"),
        _trimmed(COMPETENCIES, "title"),
        _check(COMPETENCIES, "kind_valid", "kind IN ('practical', 'clinical', 'flight')"),
        _check(COMPETENCIES, "signoffs_valid", "required_signoffs BETWEEN 1 AND 50"),
        _check(COMPETENCIES, "hours_valid", "required_hours > 0 AND required_hours <= 5000"),
        _check(COMPETENCIES, "flight_hours_required", "kind <> 'flight' OR required_hours IS NOT NULL"),
        _check(COMPETENCIES, "updated_at_valid", "updated_at >= created_at"),
    )
    op.create_table(
        ENTRIES,
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("competency_id", sa.String(128), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("asset_id", sa.String(128), nullable=True),
        sa.Column("supervisor_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("note", sa.String(500), nullable=True),
        sa.Column("evidence_file_ids", ARRAY(sa.Text()), nullable=False),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("rejection_note", sa.String(500), nullable=True),
        *_timestamps(),
        _ref(COMPETENCIES, "competency_id"),
        _ref("learners", "learner_id"),
        _ref("assets", "asset_id"),
        _ref("role_profiles", "supervisor_staff_profile_id"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_practical_log_entries_tenant_client"),
        _check(ENTRIES, "status_valid", "status IN ('submitted', 'signed_off', 'rejected')"),
        _check(ENTRIES, "end_after_start", "ended_at > started_at"),
        _check(ENTRIES, "duration_valid", "ended_at - started_at <= interval '24 hours'"),
        _check(ENTRIES, "decision_time_present", "(decided_at IS NOT NULL) = (status <> 'submitted')"),
        _check(ENTRIES, "decision_time_valid", "decided_at >= ended_at"),
        _check(ENTRIES, "rejection_note_present", "(rejection_note IS NOT NULL) = (status = 'rejected')"),
        _check(ENTRIES, "created_at_valid", "created_at >= ended_at"),
        _check(ENTRIES, "updated_at_valid", "updated_at >= created_at"),
        _trimmed(ENTRIES, "note"),
        _trimmed(ENTRIES, "rejection_note"),
        _check(ENTRIES, "evidence_ids_valid", "public.m89_evidence_ids_valid(evidence_file_ids)"),
    )
    op.create_index("ix_practical_log_entries_learner", ENTRIES, ["tenant_id", "learner_id", "id"])
    for table in (COMPETENCIES, ENTRIES):
        op.create_index(op.f(f"ix_{table}_tenant_id"), table, ["tenant_id"])
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute(f"GRANT INSERT, UPDATE ON {ENTRIES} TO nexus_app")


def downgrade() -> None:
    op.drop_table(ENTRIES)
    op.drop_table(COMPETENCIES)
    op.execute("DROP FUNCTION public.m89_evidence_ids_valid(text[])")
