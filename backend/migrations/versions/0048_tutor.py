"""M35 mastery records, learning paths, tutor settings, tutor sessions and tutor messages with tenant-bound references
and forced RLS (NEX-286). A minor's tutor session cannot exist without a guardian's consent (A-3); tutor answers are
always labelled AI and cite a source unless blocked (A-5). `nexus_app` may write tutor settings only.

`consents` gains the `(id, tenant_id)` reference key so a session's consent is bound to the session's tenant."""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql
from sqlalchemy.sql.schema import SchemaItem

revision: str = "0048_tutor"
down_revision: str | None = "0047_proctoring"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("mastery_records", "learning_paths", "tutor_settings", "tutor_sessions", "tutor_messages")
ID = sa.String(length=128)
TIERS = "('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')"
SAFETY = "('self_harm', 'violence', 'sexual', 'personal_data', 'off_topic', 'academic_integrity')"
LEARNER_ROW = (
    "role = 'learner' AND ai_generated IS NULL AND tier IS NULL AND sources IS NULL AND locale IS NULL AND "
    "blocked IS NULL AND safety_category IS NULL AND feedback IS NULL"
)
TUTOR_ROW = (
    "role = 'tutor' AND ai_generated AND tier IS NOT NULL AND sources IS NOT NULL AND locale IS NOT NULL AND "
    "blocked IS NOT NULL"
)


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


def _tenant(name: str) -> list[SchemaItem]:
    return [
        _id("tenant_id"),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f(f"fk_{name}_tenant_id_tenants")),
    ]


def _table(name: str, *items: SchemaItem, idx: dict[str, str] | None = None) -> None:
    """A table with its own `id` and the `(id, tenant_id)` reference key."""
    op.create_table(
        name,
        *items,
        _id("id"),
        *_tenant(name),
        sa.UniqueConstraint("id", "tenant_id", name=f"uq_{name}_ref_tenant"),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{name}")),
    )
    op.create_index(op.f(f"ix_{name}_tenant_id"), name, ["tenant_id"], unique=False)
    for idx_name, col in (idx or {}).items():
        op.create_index(idx_name, name, [col], unique=False)


def upgrade() -> None:
    op.create_unique_constraint("uq_consents_ref_tenant", "consents", ["id", "tenant_id"])

    t = "mastery_records"
    op.create_table(
        t,
        *_tenant(t),
        _id("learner_id"),
        _id("outcome_id"),
        _c("level", sa.String(16)),
        _c("score_bps", sa.Integer()),
        _c("evidence_count", sa.Integer()),
        _at("last_evidence_at", nullable=True),
        _at("updated_at"),
        sa.PrimaryKeyConstraint("learner_id", "outcome_id", name=op.f(f"pk_{t}")),
        _ck(t, "level_valid", "level IN ('not_started', 'emerging', 'developing', 'secure', 'mastered')"),
        _ck(t, "score_bps_valid", "score_bps BETWEEN 0 AND 10000"),
        _ck(t, "evidence_count_valid", "evidence_count >= 0"),
        _ck(t, "not_started_valid", "(level = 'not_started') = (evidence_count = 0)"),
        _ck(t, "no_evidence_valid", "evidence_count > 0 OR (score_bps = 0 AND last_evidence_at IS NULL)"),
        _ck(t, "evidence_time_valid", "evidence_count = 0 OR last_evidence_at IS NOT NULL"),
        _fk(t, "learner_id", "learners"),
        _fk(t, "outcome_id", "outcomes"),
    )
    op.create_index(op.f(f"ix_{t}_tenant_id"), t, ["tenant_id"], unique=False)
    op.create_index("ix_mastery_records_outcome", t, ["outcome_id"], unique=False)

    t = "learning_paths"
    _table(
        t,
        _id("learner_id"),
        _id("course_space_id"),
        _c("source", sa.String(16)),
        _id("assigned_by_staff_profile_id", nullable=True),
        _c("status", sa.String(16)),
        _c("steps", postgresql.JSONB()),
        _at("created_at"),
        _at("updated_at"),
        _ck(t, "source_valid", "source IN ('teacher', 'adaptive')"),
        _ck(t, "status_valid", "status IN ('active', 'paused', 'completed')"),
        _ck(t, "assigned_by_valid", "(source = 'teacher') = (assigned_by_staff_profile_id IS NOT NULL)"),
        _ck(t, "steps_valid", "jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) BETWEEN 1 AND 100"),
        _ck(t, "updated_at_valid", "updated_at >= created_at"),
        _fk(t, "learner_id", "learners"),
        _fk(t, "course_space_id", "course_spaces"),
        _fk(t, "assigned_by_staff_profile_id", "role_profiles"),
        idx={"ix_learning_paths_learner": "learner_id"},
    )

    t = "tutor_settings"
    op.create_table(
        t,
        *_tenant(t),
        _id("course_space_id"),
        _c("enabled", sa.Boolean()),
        _c("mode", sa.String(16)),
        _c("audience", sa.String(16)),
        _c("source_content_ids", postgresql.ARRAY(ID)),
        _c("daily_message_limit", sa.Integer()),
        _c("transcripts_visible_to_staff", sa.Boolean()),
        _id("updated_by_staff_profile_id"),
        _at("updated_at"),
        _c("request_key", sa.String(255), nullable=True),
        sa.PrimaryKeyConstraint("tenant_id", "course_space_id", name=op.f(f"pk_{t}")),
        _ck(t, "mode_valid", "mode IN ('hints_only', 'explain', 'socratic')"),
        _ck(t, "audience_valid", "audience IN ('children', 'teens', 'adults')"),
        _ck(t, "source_content_ids_valid", "m29_ids_valid(source_content_ids, 200)"),
        _ck(t, "daily_message_limit_valid", "daily_message_limit BETWEEN 1 AND 200"),
        _ck(t, "request_key_valid", "request_key IS NULL OR length(request_key) BETWEEN 1 AND 255"),
        _fk(t, "course_space_id", "course_spaces"),
        _fk(t, "updated_by_staff_profile_id", "role_profiles"),
    )
    op.create_index(op.f(f"ix_{t}_tenant_id"), t, ["tenant_id"], unique=False)

    t = "tutor_sessions"
    _table(
        t,
        _id("learner_id"),
        _id("course_space_id"),
        _c("learner_is_minor", sa.Boolean()),
        _id("consent_id", nullable=True),
        _c("status", sa.String(16)),
        _at("started_at"),
        _at("ended_at", nullable=True),
        _c("message_count", sa.Integer()),
        _c("transcripts_visible_to_staff", sa.Boolean()),
        _c("flagged_for_review", sa.Boolean()),
        _ck(t, "minor_consent_valid", "NOT learner_is_minor OR consent_id IS NOT NULL"),
        _ck(t, "status_valid", "status IN ('open', 'closed')"),
        _ck(t, "ended_at_valid", "(status = 'closed') = (ended_at IS NOT NULL)"),
        _ck(t, "time_order_valid", "ended_at IS NULL OR ended_at >= started_at"),
        _ck(t, "message_count_valid", "message_count >= 0"),
        _fk(t, "learner_id", "learners"),
        _fk(t, "course_space_id", "course_spaces"),
        _fk(t, "consent_id", "consents"),
        idx={"ix_tutor_sessions_space": "course_space_id", "ix_tutor_sessions_learner": "learner_id"},
    )

    t = "tutor_messages"
    _table(
        t,
        _id("session_id"),
        _c("role", sa.String(16)),
        _c("text", sa.Text()),
        _c("ai_generated", sa.Boolean(), nullable=True),
        _c("tier", sa.String(16), nullable=True),
        _c("sources", postgresql.JSONB(), nullable=True),
        _c("locale", sa.String(35), nullable=True),
        _c("blocked", sa.Boolean(), nullable=True),
        _c("safety_category", sa.String(24), nullable=True),
        _c("feedback", sa.String(16), nullable=True),
        _at("created_at"),
        _ck(t, "role_valid", "role IN ('learner', 'tutor')"),
        _ck(
            t,
            "text_valid",
            "length(btrim(text)) >= 1 AND length(text) <= CASE WHEN role = 'learner' THEN 4000 ELSE 8000 END",
        ),
        _ck(t, "role_fields_valid", f"({LEARNER_ROW}) OR ({TUTOR_ROW})"),
        _ck(t, "tier_valid", f"tier IS NULL OR tier IN {TIERS}"),
        _ck(t, "safety_category_valid", f"safety_category IS NULL OR safety_category IN {SAFETY}"),
        _ck(t, "feedback_valid", "feedback IS NULL OR feedback IN ('helpful', 'not_helpful')"),
        _ck(
            t,
            "sources_valid",
            "sources IS NULL OR (jsonb_typeof(sources) = 'array' AND jsonb_array_length(sources) <= 10)",
        ),
        _ck(t, "blocked_valid", "blocked IS NULL OR blocked = (safety_category IS NOT NULL)"),
        _ck(t, "cites_valid", "role <> 'tutor' OR blocked OR jsonb_array_length(sources) >= 1"),
        _fk(t, "session_id", "tutor_sessions"),
        idx={"ix_tutor_messages_session": "session_id"},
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
    op.execute("GRANT INSERT, UPDATE ON tutor_settings TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.drop_constraint("uq_consents_ref_tenant", "consents", type_="unique")
