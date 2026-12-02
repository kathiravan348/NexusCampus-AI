"""M36 live sessions, joins, recording metadata and AI summaries with tenant-bound references and forced RLS
(NEX-287). No column holds a join link, meeting password, provider secret or recording storage key; summaries are
always labelled AI and reach learners only once a person publishes them. `nexus_app` may schedule sessions (INSERT)
and publish a summary (column UPDATE of the publish columns only)."""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql
from sqlalchemy.sql.schema import SchemaItem

revision: str = "0049_live_classes"
down_revision: str | None = "0048_tutor"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("live_sessions", "live_joins", "live_recordings", "live_summaries")
ID = sa.String(length=128)
TIERS = "('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')"
PUBLISH_COLUMNS = "status, published_by_staff_profile_id, published_at, publish_key"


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


def _table(name: str, *items: SchemaItem, idx: dict[str, str] | None = None) -> None:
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
    for idx_name, col in (idx or {}).items():
        op.create_index(idx_name, name, [col], unique=False)


def upgrade() -> None:
    t = "live_sessions"
    _table(
        t,
        _id("course_space_id", nullable=True),
        _c("title", sa.String(200)),
        _at("scheduled_start"),
        _at("scheduled_end"),
        _c("host_staff_profile_ids", postgresql.ARRAY(ID)),
        _c("recording_enabled", sa.Boolean()),
        _c("attendance_from_joins", sa.Boolean()),
        _id("timetable_slot_id", nullable=True),
        _c("provider", sa.String(32)),
        _c("external_meeting_id", sa.String(200), nullable=True),
        _c("status", sa.String(16)),
        _at("actual_start", nullable=True),
        _at("actual_end", nullable=True),
        _at("created_at"),
        _at("updated_at"),
        _id("scheduled_by_staff_profile_id", nullable=True),
        _c("request_key", sa.String(255), nullable=True),
        sa.UniqueConstraint(
            "tenant_id", "scheduled_by_staff_profile_id", "request_key", name="uq_live_sessions_scheduler_key"
        ),
        _ck(t, "title_valid", "title = btrim(title) AND length(title) BETWEEN 1 AND 200"),
        _ck(t, "scheduled_end_valid", "scheduled_end > scheduled_start"),
        _ck(t, "hosts_valid", "cardinality(host_staff_profile_ids) >= 1 AND m29_ids_valid(host_staff_profile_ids, 10)"),
        _ck(t, "provider_valid", "provider ~ '^[a-z][a-z0-9_-]{1,31}$'"),
        _ck(
            t,
            "external_meeting_id_valid",
            "external_meeting_id IS NULL OR length(btrim(external_meeting_id)) BETWEEN 1 AND 200",
        ),
        _ck(t, "status_valid", "status IN ('scheduled', 'live', 'ended', 'cancelled')"),
        _ck(t, "actual_start_valid", "(status IN ('live', 'ended')) = (actual_start IS NOT NULL)"),
        _ck(t, "actual_end_valid", "(status = 'ended') = (actual_end IS NOT NULL)"),
        _ck(t, "actual_order_valid", "actual_end IS NULL OR actual_start IS NULL OR actual_end >= actual_start"),
        _ck(t, "updated_at_valid", "updated_at >= created_at"),
        _ck(
            t,
            "request_key_valid",
            "(request_key IS NULL) = (scheduled_by_staff_profile_id IS NULL) AND "
            "(request_key IS NULL OR length(request_key) BETWEEN 1 AND 255)",
        ),
        _fk(t, "course_space_id", "course_spaces"),
        _fk(t, "timetable_slot_id", "timetable_slots"),
        _fk(t, "scheduled_by_staff_profile_id", "role_profiles"),
        idx={"ix_live_sessions_space": "course_space_id"},
    )

    t = "live_joins"
    _table(
        t,
        _id("session_id"),
        _id("profile_id"),
        _c("role", sa.String(16)),
        _at("joined_at"),
        _at("left_at", nullable=True),
        _c("duration_seconds", sa.Integer()),
        _ck(t, "role_valid", "role IN ('host', 'participant')"),
        _ck(t, "left_at_valid", "left_at IS NULL OR left_at >= joined_at"),
        _ck(
            t,
            "duration_seconds_valid",
            "duration_seconds >= 0 AND (left_at IS NULL OR "
            "duration_seconds <= floor(extract(epoch FROM left_at - joined_at)))",
        ),
        _fk(t, "session_id", "live_sessions"),
        _fk(t, "profile_id", "role_profiles"),
        idx={"ix_live_joins_session": "session_id"},
    )

    t = "live_recordings"
    _table(
        t,
        _id("session_id"),
        _c("status", sa.String(16)),
        _c("duration_seconds", sa.Integer(), nullable=True),
        _c("size_bytes", sa.BigInteger(), nullable=True),
        _c("delete_on", sa.Date()),
        _c("visible_to_learners", sa.Boolean()),
        _c("notice_shown_to_participants", sa.Boolean()),
        _at("created_at"),
        sa.UniqueConstraint("id", "session_id", "tenant_id", name="uq_live_recordings_session_ref"),
        _ck(t, "status_valid", "status IN ('processing', 'ready', 'failed', 'deleted')"),
        _ck(t, "duration_seconds_valid", "duration_seconds IS NULL OR duration_seconds >= 0"),
        _ck(t, "size_bytes_valid", "size_bytes IS NULL OR size_bytes >= 1"),
        _ck(t, "delete_on_valid", "delete_on >= (created_at AT TIME ZONE 'UTC')::date"),
        _ck(t, "notice_valid", "notice_shown_to_participants"),
        _fk(t, "session_id", "live_sessions"),
        idx={"ix_live_recordings_session": "session_id"},
    )

    t = "live_summaries"
    _table(
        t,
        _id("session_id"),
        _id("recording_id"),
        _c("ai_generated", sa.Boolean()),
        _c("tier", sa.String(16)),
        _c("language", sa.String(35)),
        _c("summary", sa.Text()),
        _c("chapters", postgresql.JSONB()),
        _c("status", sa.String(16)),
        _id("published_by_staff_profile_id", nullable=True),
        _at("published_at", nullable=True),
        _at("created_at"),
        _c("publish_key", sa.String(255), nullable=True),
        sa.UniqueConstraint("session_id", name="uq_live_summaries_session"),
        _ck(t, "ai_generated_valid", "ai_generated"),
        _ck(t, "tier_valid", f"tier IN {TIERS}"),
        _ck(t, "language_valid", "length(language) BETWEEN 2 AND 35"),
        _ck(t, "summary_valid", "summary = btrim(summary) AND length(summary) BETWEEN 1 AND 5000"),
        _ck(t, "chapters_valid", "jsonb_typeof(chapters) = 'array' AND jsonb_array_length(chapters) <= 50"),
        _ck(t, "status_valid", "status IN ('draft', 'published')"),
        _ck(
            t,
            "published_valid",
            "(status = 'published') = (published_by_staff_profile_id IS NOT NULL) AND "
            "(status = 'published') = (published_at IS NOT NULL)",
        ),
        _ck(t, "published_at_valid", "published_at IS NULL OR published_at >= created_at"),
        _ck(
            t,
            "publish_key_valid",
            "publish_key IS NULL OR (length(publish_key) BETWEEN 1 AND 255 AND status = 'published')",
        ),
        _fk(t, "session_id", "live_sessions"),
        sa.ForeignKeyConstraint(
            ["recording_id", "session_id", "tenant_id"],
            ["live_recordings.id", "live_recordings.session_id", "live_recordings.tenant_id"],
            name=op.f("fk_live_summaries_recording_session"),
        ),
        _fk(t, "published_by_staff_profile_id", "role_profiles"),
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
    op.execute("GRANT INSERT ON live_sessions TO nexus_app")
    op.execute(f"GRANT UPDATE ({PUBLISH_COLUMNS}) ON live_summaries TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
