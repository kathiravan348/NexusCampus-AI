"""M46 early warning: engagement snapshots, AI risk scores with their factors and staff interventions, with tenant-bound
references and forced RLS (NEX-290, D104). Risk data is never shown to learners or families (A-3); a person reviews
every score and plans any intervention (A-4). Factors never come from health (M61) or safeguarding (M62) data. Review
notes, plans and outcomes are personal data (V-7). `nexus_app` reads all three tables, may update only the review
columns of `risk_scores`, and may insert and update `interventions`."""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql
from sqlalchemy.sql.schema import SchemaItem

revision: str = "0052_early_warning"
down_revision: str | None = "0051_inclusion"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("engagement_snapshots", "risk_scores", "interventions")
REVIEW_COLUMNS = "status, reviewed_by_staff_profile_id, reviewed_at, review_note, review_key"
ID = sa.String(length=128)
FACTORS_VALID = """
CREATE FUNCTION m46_factors_valid(factors jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE AS $$
DECLARE
  factor jsonb;
  weight numeric;
  previous numeric := 10000;
  total numeric := 0;
  codes text[] := '{}';
BEGIN
  IF jsonb_typeof(factors) IS DISTINCT FROM 'array' OR jsonb_array_length(factors) NOT BETWEEN 1 AND 8 THEN
    RETURN false;
  END IF;
  FOR factor IN SELECT value FROM jsonb_array_elements(factors) LOOP
    IF jsonb_typeof(factor) IS DISTINCT FROM 'object'
       OR (SELECT count(*) FROM jsonb_object_keys(factor)) <> 4
       OR jsonb_typeof(factor -> 'code') IS DISTINCT FROM 'string'
       OR jsonb_typeof(factor -> 'weightBps') IS DISTINCT FROM 'number'
       OR jsonb_typeof(factor -> 'detail') IS DISTINCT FROM 'string'
       OR jsonb_typeof(factor -> 'sourceModule') IS DISTINCT FROM 'string' THEN
      RETURN false;
    END IF;
    weight := (factor ->> 'weightBps')::numeric;
    IF weight <> trunc(weight) OR weight < 1 OR weight > previous THEN
      RETURN false;
    END IF;
    IF factor ->> 'code' NOT IN (
         'attendance_drop', 'missing_work', 'late_work', 'low_scores', 'score_decline', 'low_engagement'
       ) OR factor ->> 'code' = ANY(codes)
       OR factor ->> 'sourceModule' NOT IN ('M17', 'M20', 'M30', 'M32', 'M33', 'M35')
       OR factor ->> 'detail' <> btrim(factor ->> 'detail')
       OR length(factor ->> 'detail') NOT BETWEEN 1 AND 300 THEN
      RETURN false;
    END IF;
    previous := weight;
    total := total + weight;
    codes := codes || (factor ->> 'code');
  END LOOP;
  RETURN total <= 10000;
END
$$
"""


# Replay keys are `<c|u>:<user id>:<key>` (user id and key up to 128 characters each), at most 50 per row.
KEYS_VALID = """
CREATE FUNCTION m46_keys_valid(keys text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT cardinality(keys) <= 50 AND coalesce(array_ndims(keys), 1) = 1
    AND NOT EXISTS (SELECT 1 FROM unnest(keys) AS ref(k) WHERE k IS NULL OR length(k) NOT BETWEEN 1 AND 260)
$$
"""


def _c(name: str, typ: sa.types.TypeEngine[Any], nullable: bool = False) -> sa.Column[Any]:
    return sa.Column(name, typ, nullable=nullable)


def _id(name: str, nullable: bool = False) -> sa.Column[str]:
    return sa.Column(name, ID, nullable=nullable)


def _at(name: str, nullable: bool = False) -> sa.Column[object]:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def _fk(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column, "tenant_id"],
        [f"{target}.id", f"{target}.tenant_id"],
        name=op.f(f"fk_{table}_{column}_tenant_id_{target}"),
    )


def _ck(table: str, name: str, sql: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(sql, name=op.f(f"ck_{table}_{name}"))


def _text(column: str, low: int, high: int) -> str:
    return f"{column} = btrim({column}) AND length({column}) BETWEEN {low} AND {high}"


def _count(table: str, column: str) -> sa.CheckConstraint:
    return _ck(table, f"{column}_valid", f"{column} >= 0")


def _bps(table: str, column: str) -> sa.CheckConstraint:
    return _ck(table, f"{column}_valid", f"{column} IS NULL OR {column} BETWEEN 0 AND 10000")


def _table(name: str, *items: SchemaItem, idx: dict[str, list[str]] | None = None) -> None:
    """A table with its own `id`, `tenant_id` and the `(id, tenant_id)` reference key."""
    op.create_table(
        name,
        *items,
        _id("id"),
        _id("tenant_id"),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f(f"fk_{name}_tenant_id_tenants")),
        sa.UniqueConstraint("id", "tenant_id", name=f"uq_{name}_ref_tenant"),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{name}")),
    )
    op.create_index(op.f(f"ix_{name}_tenant_id"), name, ["tenant_id"], unique=False)
    for idx_name, cols in (idx or {}).items():
        op.create_index(idx_name, name, cols, unique=False)


def upgrade() -> None:
    op.execute(FACTORS_VALID)
    op.execute(KEYS_VALID)

    t = "engagement_snapshots"
    _table(
        t,
        _id("learner_id"),
        _id("course_space_id", nullable=True),
        _c("period_start", sa.Date()),
        _c("period_end", sa.Date()),
        *(
            _c(name, sa.Integer())
            for name in (
                "logins",
                "active_minutes",
                "items_completed",
                "submissions_on_time",
                "submissions_late",
                "submissions_missing",
            )
        ),
        _c("attendance_bps", sa.Integer(), nullable=True),
        _c("average_score_bps", sa.Integer(), nullable=True),
        _at("computed_at"),
        sa.UniqueConstraint(
            "learner_id",
            "course_space_id",
            "period_start",
            "period_end",
            name="uq_engagement_snapshots_period",
            postgresql_nulls_not_distinct=True,
        ),
        _ck(t, "period_valid", "period_end >= period_start"),
        _count(t, "logins"),
        _count(t, "active_minutes"),
        _count(t, "items_completed"),
        _count(t, "submissions_on_time"),
        _count(t, "submissions_late"),
        _count(t, "submissions_missing"),
        _bps(t, "attendance_bps"),
        _bps(t, "average_score_bps"),
        _fk(t, "learner_id", "learners"),
        _fk(t, "course_space_id", "course_spaces"),
    )

    t = "risk_scores"
    _table(
        t,
        _id("learner_id"),
        _c("ai_generated", sa.Boolean()),
        _c("tier", sa.String(16)),
        _c("model_version", sa.String(64)),
        _c("score_bps", sa.Integer()),
        _c("level", sa.String(8)),
        _c("factors", postgresql.JSONB()),
        _at("computed_at"),
        _at("valid_until"),
        _c("status", sa.String(16)),
        _id("reviewed_by_staff_profile_id", nullable=True),
        _at("reviewed_at", nullable=True),
        _c("review_note", sa.Text(), nullable=True),
        _c("review_key", sa.String(255), nullable=True),
        sa.UniqueConstraint("id", "learner_id", "tenant_id", name="uq_risk_scores_learner_ref"),
        _ck(t, "ai_generated_valid", "ai_generated"),
        _ck(t, "tier_valid", "tier IN ('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')"),
        _ck(t, "model_version_valid", _text("model_version", 1, 64)),
        _ck(t, "score_bps_valid", "score_bps BETWEEN 0 AND 10000"),
        _ck(t, "level_valid", "level IN ('low', 'medium', 'high')"),
        _ck(t, "factors_valid", "m46_factors_valid(factors)"),
        _ck(t, "valid_until_valid", "valid_until > computed_at"),
        _ck(t, "status_valid", "status IN ('open', 'confirmed', 'dismissed')"),
        _ck(
            t,
            "review_valid",
            "(status <> 'open') = (reviewed_by_staff_profile_id IS NOT NULL) "
            "AND (status <> 'open') = (reviewed_at IS NOT NULL)",
        ),
        _ck(t, "reviewed_at_valid", "reviewed_at IS NULL OR reviewed_at >= computed_at"),
        _ck(
            t,
            "review_note_valid",
            f"(status <> 'dismissed' OR review_note IS NOT NULL) "
            f"AND (review_note IS NULL OR ({_text('review_note', 1, 1000)}))",
        ),
        _ck(t, "review_key_valid", "review_key IS NULL OR length(review_key) BETWEEN 1 AND 255"),
        _fk(t, "learner_id", "learners"),
        _fk(t, "reviewed_by_staff_profile_id", "role_profiles"),
        idx={"ix_risk_scores_learner": ["learner_id"]},
    )

    t = "interventions"
    _table(
        t,
        _id("learner_id"),
        _id("risk_score_id", nullable=True),
        _c("kind", sa.String(24)),
        _c("title", sa.String(200)),
        _c("plan", sa.Text()),
        _id("owner_staff_profile_id"),
        _id("created_by_staff_profile_id"),
        _c("status", sa.String(16)),
        _c("start_on", sa.Date()),
        _c("review_on", sa.Date(), nullable=True),
        _c("outcome", sa.Text(), nullable=True),
        _at("created_at"),
        _at("updated_at"),
        _c("request_keys", postgresql.ARRAY(sa.Text())),
        _ck(
            t,
            "kind_valid",
            "kind IN ('meeting', 'tutoring', 'family_contact', 'learning_plan', 'counselling_referral', 'other')",
        ),
        _ck(t, "title_valid", _text("title", 1, 200)),
        _ck(t, "plan_valid", _text("plan", 0, 2000)),
        _ck(t, "status_valid", "status IN ('planned', 'in_progress', 'completed', 'cancelled')"),
        _ck(t, "review_on_valid", "review_on IS NULL OR review_on >= start_on"),
        _ck(
            t,
            "outcome_valid",
            f"(status <> 'completed' OR outcome IS NOT NULL) AND (outcome IS NULL OR ({_text('outcome', 1, 2000)}))",
        ),
        _ck(t, "updated_at_valid", "updated_at >= created_at"),
        _ck(
            t,
            "request_keys_valid",
            "m46_keys_valid(request_keys)",
        ),
        _fk(t, "learner_id", "learners"),
        _fk(t, "owner_staff_profile_id", "role_profiles"),
        _fk(t, "created_by_staff_profile_id", "role_profiles"),
        # A linked score belongs to the same learner.
        sa.ForeignKeyConstraint(
            ["risk_score_id", "learner_id", "tenant_id"],
            ["risk_scores.id", "risk_scores.learner_id", "risk_scores.tenant_id"],
            name=op.f("fk_interventions_risk_score_id_learner_id_tenant_id_risk_scores"),
        ),
        idx={"ix_interventions_learner": ["learner_id"]},
    )

    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute(f"GRANT UPDATE ({REVIEW_COLUMNS}) ON risk_scores TO nexus_app")
    op.execute("GRANT INSERT, UPDATE ON interventions TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m46_keys_valid(text[])")
    op.execute("DROP FUNCTION m46_factors_valid(jsonb)")
