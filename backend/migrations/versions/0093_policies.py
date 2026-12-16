"""M90 policies, policy versions and append-only policy acknowledgements (NEX-485).

All three tables are tenant-owned with forced RLS and composite tenant foreign keys. At most one `approved` version
per policy (partial UNIQUE). `nexus_app` has SELECT on all tables, UPDATE on `policy_versions` (approve, supersede)
and INSERT on `policy_acknowledgements` (append-only); no DELETE.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY

revision: str = "0093_policies"
down_revision: str | None = "0092_governance"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ID_LENGTH = 128
_TABLES = ("policies", "policy_versions", "policy_acknowledgements")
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
        CREATE FUNCTION m90_valid_audiences(audiences text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
            SELECT (cardinality(audiences) = 0 OR (array_ndims(audiences) = 1 AND array_lower(audiences, 1) = 1))
                AND cardinality(audiences) <= 5
                AND (SELECT count(DISTINCT item) = cardinality(audiences) FROM unnest(audiences) AS item)
                AND NOT EXISTS (
                    SELECT 1 FROM unnest(audiences) AS item
                    WHERE item IS NULL
                        OR item NOT IN ('all_staff', 'teaching_staff', 'learners', 'guardians', 'governors')
                )
        $$
        """)

    table = "policies"
    op.create_table(
        table,
        *_base(),
        sa.Column("institution_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("code", sa.String(32), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("category", sa.String(13), nullable=False),
        sa.Column("owner_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("review_every_months", sa.Integer(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        *_timestamps(),
        _ref(table, "institution_id", "institutions"),
        _ref(table, "owner_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_policies_ref_tenant"),
        _check(table, "code_valid", "code ~ '^[A-Z0-9][A-Z0-9-]{1,31}$'"),
        _check(table, "title_valid", _label("title", 200)),
        _check(
            table,
            "category_valid",
            "category IN ('safeguarding', 'academic', 'hr', 'finance', 'it_data', 'health_safety', 'other')",
        ),
        _check(table, "review_every_months_valid", "review_every_months BETWEEN 1 AND 60"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
    )

    table = "policy_versions"
    op.create_table(
        table,
        *_base(),
        sa.Column("policy_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("file_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("change_summary", sa.String(1000), nullable=False),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("approved_by_staff_profile_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("approving_body_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("effective_from", sa.Date(), nullable=True),
        sa.Column("next_review_on", sa.Date(), nullable=True),
        sa.Column("acknowledgement_required", sa.Boolean(), nullable=False),
        sa.Column("audiences", ARRAY(sa.Text()), nullable=False),
        sa.Column("acknowledge_within_days", sa.Integer(), nullable=True),
        *_timestamps(),
        _ref(table, "policy_id", "policies"),
        _ref(table, "approved_by_staff_profile_id", "role_profiles"),
        _ref(table, "approving_body_id", "governance_bodies"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_policy_versions_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "policy_id", "version", name="uq_policy_versions_policy_version"),
        _check(table, "version_valid", "version >= 1"),
        _check(table, "file_id_valid", "file_id ~ '^[^:/\\\\[:space:]]+$'"),
        _check(table, "change_summary_valid", _label("change_summary", 1000)),
        _check(table, "status_valid", "status IN ('draft', 'approved', 'superseded')"),
        _check(table, "approver_iff_decided", "(approved_by_staff_profile_id IS NOT NULL) = (status <> 'draft')"),
        _check(table, "approved_at_iff_decided", "(approved_at IS NOT NULL) = (status <> 'draft')"),
        _check(table, "approved_at_valid", "approved_at IS NULL OR approved_at >= created_at"),
        _check(table, "effective_from_iff_decided", "(effective_from IS NOT NULL) = (status <> 'draft')"),
        _check(table, "next_review_iff_effective", "(next_review_on IS NOT NULL) = (effective_from IS NOT NULL)"),
        _check(table, "next_review_after_effective", "next_review_on IS NULL OR next_review_on > effective_from"),
        _check(table, "audiences_valid", "m90_valid_audiences(audiences)"),
        _check(table, "audiences_iff_required", "(cardinality(audiences) > 0) = acknowledgement_required"),
        _check(
            table,
            "acknowledge_within_days_valid",
            "(acknowledge_within_days IS NOT NULL) = acknowledgement_required "
            "AND (acknowledge_within_days IS NULL OR acknowledge_within_days BETWEEN 1 AND 90)",
        ),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
    )
    op.create_index("ix_policy_versions_policy", table, ["tenant_id", "policy_id", "id"])
    op.create_index(
        "uq_policy_versions_one_approved",
        table,
        ["tenant_id", "policy_id"],
        unique=True,
        postgresql_where=sa.text("status = 'approved'"),
    )

    table = "policy_acknowledgements"
    op.create_table(
        table,
        *_base(),
        sa.Column("policy_version_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("subject_kind", sa.String(8), nullable=False),
        sa.Column("role_profile_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("learner_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("acknowledged_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        _ref(table, "policy_version_id", "policy_versions"),
        _ref(table, "role_profile_id", "role_profiles"),
        _ref(table, "learner_id", "learners"),
        _check(table, "subject_kind_valid", "subject_kind IN ('staff', 'learner', 'guardian')"),
        _check(
            table,
            "role_profile_iff_staff_or_guardian",
            "(role_profile_id IS NOT NULL) = (subject_kind IN ('staff', 'guardian'))",
        ),
        _check(table, "learner_iff_learner", "(learner_id IS NOT NULL) = (subject_kind = 'learner')"),
        _check(table, "created_after_acknowledged", "created_at >= acknowledged_at"),
    )
    op.create_index("ix_policy_acknowledgements_version", table, ["tenant_id", "policy_version_id", "id"])
    op.execute(
        "CREATE UNIQUE INDEX uq_policy_acknowledgements_subject ON policy_acknowledgements "
        "(tenant_id, policy_version_id, subject_kind, (coalesce(role_profile_id, learner_id)))"
    )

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
    op.execute("GRANT UPDATE ON policy_versions TO nexus_app")
    op.execute("GRANT INSERT ON policy_acknowledgements TO nexus_app")


def downgrade() -> None:
    for table in reversed(_TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m90_valid_audiences(text[])")
