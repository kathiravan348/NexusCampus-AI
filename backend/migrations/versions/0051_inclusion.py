"""M38 inclusion: support plans, goals, accommodations, support sessions and goal progress with tenant-bound references
and forced RLS (NEX-305, D102). Every M38 record is restricted personal data (G-6, V-7); `needs_summary` is health-like
and never leaves the plan team. A goal leaves `draft` only with a person's approval and keeps the AI's original wording
beside it (A-3, A-4). `nexus_app` may record sessions and goal progress (INSERT) and read everything else."""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql
from sqlalchemy.sql.schema import SchemaItem

revision: str = "0051_inclusion"
down_revision: str | None = "0050_early_years"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = (
    "support_plans",
    "support_goals",
    "support_accommodations",
    "support_sessions",
    "support_goal_progress",
)
ID = sa.String(length=128)


def _c(name: str, typ: sa.types.TypeEngine[Any], nullable: bool = False) -> sa.Column[Any]:
    return sa.Column(name, typ, nullable=nullable)


def _id(name: str, nullable: bool = False) -> sa.Column[str]:
    return sa.Column(name, ID, nullable=nullable)


def _at(name: str, nullable: bool = False) -> sa.Column[object]:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def _ids(name: str) -> sa.Column[Any]:
    return sa.Column(name, postgresql.ARRAY(ID), nullable=False)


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
    t = "support_plans"
    _table(
        t,
        _id("learner_id"),
        _c("kind", sa.String(24)),
        _c("status", sa.String(16)),
        _c("start_on", sa.Date()),
        _c("review_on", sa.Date()),
        _c("end_on", sa.Date(), nullable=True),
        _id("coordinator_staff_profile_id"),
        _ids("team_staff_profile_ids"),
        _c("guardian", sa.String(16)),
        _c("guardian_responded_on", sa.Date(), nullable=True),
        _c("strengths", sa.Text()),
        _c("needs_summary", sa.Text()),
        _at("created_at"),
        _at("updated_at"),
        _ck(t, "kind_valid", "kind IN ('iep', 'ilp', 'accommodation_plan', 'other')"),
        _ck(t, "status_valid", "status IN ('draft', 'active', 'under_review', 'closed')"),
        _ck(t, "review_on_valid", "review_on >= start_on"),
        _ck(t, "end_on_valid", "(status = 'closed') = (end_on IS NOT NULL) AND (end_on IS NULL OR end_on >= start_on)"),
        _ck(
            t,
            "team_valid",
            "cardinality(team_staff_profile_ids) >= 1 AND m29_ids_valid(team_staff_profile_ids, 20) "
            "AND coordinator_staff_profile_id = ANY(team_staff_profile_ids)",
        ),
        _ck(t, "guardian_valid", "guardian IN ('invited', 'agreed', 'declined', 'not_applicable')"),
        _ck(
            t,
            "guardian_responded_on_valid",
            "(guardian IN ('agreed', 'declined')) = (guardian_responded_on IS NOT NULL)",
        ),
        _ck(t, "strengths_valid", _text("strengths", 0, 4000)),
        _ck(t, "needs_summary_valid", _text("needs_summary", 0, 4000)),
        _ck(t, "updated_at_valid", "updated_at >= created_at"),
        _fk(t, "learner_id", "learners"),
        _fk(t, "coordinator_staff_profile_id", "role_profiles"),
        idx={"ix_support_plans_learner": ["learner_id"]},
    )
    op.create_index("ix_support_plans_team", t, ["team_staff_profile_ids"], unique=False, postgresql_using="gin")

    t = "support_goals"
    _table(
        t,
        _id("plan_id"),
        _c("area", sa.String(24)),
        _c("statement", sa.Text()),
        _c("measure", sa.Text()),
        _c("target_date", sa.Date()),
        _ids("outcome_ids"),
        _c("source", sa.String(16)),
        _c("ai_draft_statement", sa.Text(), nullable=True),
        _c("status", sa.String(16)),
        _id("approved_by_staff_profile_id", nullable=True),
        _at("approved_at", nullable=True),
        sa.UniqueConstraint("id", "plan_id", "tenant_id", name="uq_support_goals_plan_ref"),
        _ck(
            t,
            "area_valid",
            "area IN ('communication', 'literacy', 'numeracy', 'social_emotional', 'motor', 'independence', 'other')",
        ),
        _ck(t, "statement_valid", _text("statement", 1, 1000)),
        _ck(t, "measure_valid", _text("measure", 1, 500)),
        _ck(t, "outcome_ids_valid", "m29_ids_valid(outcome_ids, 10)"),
        _ck(t, "source_valid", "source IN ('manual', 'ai_draft')"),
        _ck(
            t,
            "ai_draft_valid",
            "(source = 'ai_draft') = (ai_draft_statement IS NOT NULL) AND "
            f"(ai_draft_statement IS NULL OR ({_text('ai_draft_statement', 1, 1000)}))",
        ),
        _ck(t, "status_valid", "status IN ('draft', 'active', 'achieved', 'discontinued')"),
        _ck(
            t,
            "approval_valid",
            "(status <> 'draft') = (approved_by_staff_profile_id IS NOT NULL) AND "
            "(status <> 'draft') = (approved_at IS NOT NULL)",
        ),
        _fk(t, "plan_id", "support_plans"),
        _fk(t, "approved_by_staff_profile_id", "role_profiles"),
        idx={"ix_support_goals_plan": ["plan_id"]},
    )

    t = "support_accommodations"
    _table(
        t,
        _id("plan_id"),
        _c("category", sa.String(24)),
        _c("details", sa.Text()),
        _c("applies_to", sa.String(16)),
        _c("extra_time_percent", sa.Integer(), nullable=True),
        _c("active", sa.Boolean()),
        _c("start_on", sa.Date()),
        _c("end_on", sa.Date(), nullable=True),
        _ck(
            t,
            "category_valid",
            "category IN ('extra_time', 'separate_room', 'reader', 'scribe', 'assistive_technology', 'rest_breaks', "
            "'modified_materials', 'seating', 'other')",
        ),
        _ck(t, "details_valid", _text("details", 0, 500)),
        _ck(t, "applies_to_valid", "applies_to IN ('classroom', 'tests', 'exams', 'all')"),
        _ck(
            t,
            "extra_time_valid",
            "(category = 'extra_time') = (extra_time_percent IS NOT NULL) AND "
            "(extra_time_percent IS NULL OR extra_time_percent BETWEEN 1 AND 100)",
        ),
        _ck(t, "end_on_valid", "end_on IS NULL OR end_on >= start_on"),
        _fk(t, "plan_id", "support_plans"),
        idx={"ix_support_accommodations_plan": ["plan_id"]},
    )

    t = "support_sessions"
    _table(
        t,
        _id("plan_id"),
        _id("goal_id", nullable=True),
        _c("date", sa.Date()),
        _c("minutes", sa.Integer()),
        _id("delivered_by_staff_profile_id"),
        _c("note", sa.Text(), nullable=True),
        _c("request_key", sa.String(255), nullable=True),
        sa.UniqueConstraint(
            "plan_id", "delivered_by_staff_profile_id", "request_key", name="uq_support_sessions_recorder_key"
        ),
        _ck(t, "minutes_valid", "minutes BETWEEN 1 AND 600"),
        _ck(t, "note_valid", f"note IS NULL OR ({_text('note', 0, 2000)})"),
        _ck(t, "request_key_valid", "request_key IS NULL OR length(request_key) BETWEEN 1 AND 255"),
        _fk(t, "plan_id", "support_plans"),
        _fk(t, "delivered_by_staff_profile_id", "role_profiles"),
        # A session's goal belongs to the same plan.
        sa.ForeignKeyConstraint(
            ["goal_id", "plan_id", "tenant_id"],
            ["support_goals.id", "support_goals.plan_id", "support_goals.tenant_id"],
            name=op.f("fk_support_sessions_goal_id_plan_id_tenant_id_support_goals"),
        ),
    )

    t = "support_goal_progress"
    _table(
        t,
        _id("goal_id"),
        _c("recorded_on", sa.Date()),
        _c("rating", sa.String(16)),
        _c("note", sa.Text(), nullable=True),
        _id("recorded_by_staff_profile_id"),
        _c("request_key", sa.String(255), nullable=True),
        sa.UniqueConstraint(
            "goal_id", "recorded_by_staff_profile_id", "request_key", name="uq_support_goal_progress_recorder_key"
        ),
        _ck(t, "rating_valid", "rating IN ('not_started', 'emerging', 'progressing', 'achieved')"),
        _ck(t, "note_valid", f"note IS NULL OR ({_text('note', 0, 2000)})"),
        _ck(t, "request_key_valid", "request_key IS NULL OR length(request_key) BETWEEN 1 AND 255"),
        _fk(t, "goal_id", "support_goals"),
        _fk(t, "recorded_by_staff_profile_id", "role_profiles"),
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
    op.execute("GRANT INSERT ON support_sessions, support_goal_progress TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
