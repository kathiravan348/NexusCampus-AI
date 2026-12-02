"""M34 proctoring settings, sessions, recording segment metadata and flags with tenant-bound references and forced RLS
(NEX-285). Nothing biometric is stored: no image, face template, match score, gaze, emotion or behaviour inference, and
no recording storage key or URL. `nexus_app` may only update the two staff decision columns."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.sql.schema import SchemaItem

revision: str = "0047_proctoring"
down_revision: str | None = "0046_test_attempt_writes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("proctoring_settings", "proctoring_sessions", "recording_segments", "proctoring_flags")
ID = sa.String(length=128)
DECIDED = "identity_result IN ('verified', 'not_verified')"
REVIEWED = "review <> 'pending'"
# Staff decisions are the only writes (column-level grants); the attempt and its scores never change here.
DECISION_COLUMNS = {
    "proctoring_flags": "review, reviewed_by_staff_profile_id, reviewed_at, review_note, decision_key",
    "proctoring_sessions": "identity_result, identity_checked_by_staff_profile_id, identity_checked_at, identity_key",
}


def _c(name: str, typ: sa.types.TypeEngine[object], nullable: bool = False) -> sa.Column[object]:
    return sa.Column(name, typ, nullable=nullable)


def _id(name: str, nullable: bool = False) -> sa.Column[str]:
    return sa.Column(name, ID, nullable=nullable)


def _fk(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column, "tenant_id"],
        [f"{target}.id", f"{target}.tenant_id"],
        name=op.f(f"fk_{table}_{column}_tenant_id_{target}"),
    )


def _ck(table: str, name: str, sql: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(sql, name=op.f(f"ck_{table}_{name}"))


def _table(name: str, *items: SchemaItem, idx: dict[str, str] | None = None) -> None:
    op.create_table(
        name,
        *items,
        _id("id"),
        _id("tenant_id"),
        sa.UniqueConstraint("id", "tenant_id", name=f"uq_{name}_ref_tenant"),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f(f"fk_{name}_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{name}")),
    )
    op.create_index(op.f(f"ix_{name}_tenant_id"), name, ["tenant_id"], unique=False)
    for idx_name, col in (idx or {}).items():
        op.create_index(idx_name, name, [col], unique=False)


def upgrade() -> None:
    dt, s = sa.DateTime(timezone=True), sa.String
    t = "proctoring_settings"
    _table(
        t,
        _id("test_id"),
        _c("provider", s(32)),
        _c("identity_check", s(24)),
        _c("browser_lock", sa.Boolean()),
        _c("recording", s(24)),
        _c("retention_days", sa.Integer(), True),
        _c("ai_flagging", sa.Boolean()),
        _c("notice_version", s(32)),
        _id("updated_by_staff_profile_id"),
        _c("updated_at", dt),
        _ck(t, "provider_valid", "provider ~ '^[a-z][a-z0-9_-]{1,31}$'"),
        _ck(t, "identity_check_valid", "identity_check IN ('none', 'staff_photo_match', 'id_document_view')"),
        _ck(t, "recording_valid", "recording IN ('none', 'screen', 'screen_and_camera')"),
        _ck(
            t,
            "retention_days_valid",
            "(recording <> 'none') = (retention_days IS NOT NULL) AND "
            "(retention_days IS NULL OR retention_days BETWEEN 1 AND 365)",
        ),
        _ck(t, "ai_flagging_valid", "NOT ai_flagging OR recording <> 'none'"),
        _ck(t, "notice_version_valid", "length(btrim(notice_version)) BETWEEN 1 AND 32"),
        _fk(t, "test_id", "online_tests"),
        _fk(t, "updated_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("tenant_id", "test_id", name="uq_proctoring_settings_tenant_test"),
    )

    t = "proctoring_sessions"
    _table(
        t,
        _id("test_id"),
        _id("attempt_id"),
        _id("learner_id"),
        _c("status", s(16)),
        _c("notice_version", s(32)),
        _c("notice_accepted_at", dt, True),
        _c("identity_result", s(16)),
        _id("identity_checked_by_staff_profile_id", True),
        _c("identity_checked_at", dt, True),
        _c("started_at", dt, True),
        _c("ended_at", dt, True),
        _c("identity_key", s(255), True),
        _ck(t, "status_valid", "status IN ('waiting', 'in_progress', 'ended')"),
        _ck(t, "notice_version_valid", "length(btrim(notice_version)) BETWEEN 1 AND 32"),
        _ck(t, "notice_accepted_valid", "(status <> 'waiting') = (notice_accepted_at IS NOT NULL)"),
        _ck(t, "identity_result_valid", "identity_result IN ('not_required', 'pending', 'verified', 'not_verified')"),
        _ck(
            t,
            "identity_decided_valid",
            f"({DECIDED}) = (identity_checked_by_staff_profile_id IS NOT NULL) AND "
            f"({DECIDED}) = (identity_checked_at IS NOT NULL)",
        ),
        _ck(t, "started_at_valid", "(status <> 'waiting') = (started_at IS NOT NULL)"),
        _ck(t, "ended_at_valid", "(status = 'ended') = (ended_at IS NOT NULL)"),
        _ck(t, "time_order_valid", "started_at IS NULL OR ended_at IS NULL OR ended_at >= started_at"),
        _ck(
            t,
            "identity_key_valid",
            "identity_key IS NULL OR (length(identity_key) BETWEEN 1 AND 255 AND "
            "identity_checked_by_staff_profile_id IS NOT NULL)",
        ),
        _fk(t, "test_id", "online_tests"),
        _fk(t, "attempt_id", "test_attempts"),
        _fk(t, "learner_id", "learners"),
        _fk(t, "identity_checked_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("attempt_id", name="uq_proctoring_sessions_attempt"),
        idx={"ix_proctoring_sessions_test": "test_id", "ix_proctoring_sessions_learner": "learner_id"},
    )

    t = "recording_segments"
    _table(
        t,
        _id("session_id"),
        _c("kind", s(16)),
        _c("started_at", dt),
        _c("ended_at", dt),
        _c("size_bytes", sa.BigInteger()),
        _c("delete_on", sa.Date()),
        _ck(t, "kind_valid", "kind IN ('screen', 'camera')"),
        _ck(t, "time_order_valid", "ended_at > started_at"),
        _ck(t, "size_bytes_valid", "size_bytes BETWEEN 1 AND 10000000000"),
        _ck(t, "delete_on_valid", "delete_on >= (started_at AT TIME ZONE 'UTC')::date"),
        _fk(t, "session_id", "proctoring_sessions"),
        idx={"ix_recording_segments_session": "session_id"},
    )

    t = "proctoring_flags"
    _table(
        t,
        _id("session_id"),
        _c("kind", s(32)),
        _c("source", s(16)),
        _c("ai_generated", sa.Boolean()),
        _c("confidence_bps", sa.Integer(), True),
        _c("reason", s(300)),
        _c("occurred_at", dt),
        _c("offset_seconds", sa.Integer()),
        _c("review", s(16)),
        _id("reviewed_by_staff_profile_id", True),
        _c("reviewed_at", dt, True),
        _c("review_note", sa.Text(), True),
        _c("decision_key", s(255), True),
        _ck(
            t,
            "kind_valid",
            "kind IN ('tab_switch', 'window_blur', 'copy_paste', 'device_disconnected', 'no_person_visible', "
            "'another_person_visible', 'other_voices', 'other')",
        ),
        _ck(t, "source_valid", "source IN ('browser', 'ai', 'staff')"),
        _ck(t, "ai_generated_valid", "ai_generated = (source = 'ai')"),
        _ck(
            t,
            "confidence_bps_valid",
            "(source = 'ai') = (confidence_bps IS NOT NULL) AND "
            "(confidence_bps IS NULL OR confidence_bps BETWEEN 0 AND 10000)",
        ),
        _ck(t, "reason_valid", "length(btrim(reason)) BETWEEN 1 AND 300"),
        _ck(t, "offset_seconds_valid", "offset_seconds >= 0"),
        _ck(t, "review_valid", "review IN ('pending', 'dismissed', 'upheld')"),
        _ck(
            t,
            "reviewed_valid",
            f"({REVIEWED}) = (reviewed_by_staff_profile_id IS NOT NULL) AND ({REVIEWED}) = (reviewed_at IS NOT NULL)",
        ),
        _ck(t, "reviewed_at_order_valid", "reviewed_at IS NULL OR reviewed_at >= occurred_at"),
        _ck(t, "review_note_valid", "review_note IS NULL OR length(btrim(review_note)) BETWEEN 1 AND 1000"),
        _ck(t, "upheld_note_valid", "review <> 'upheld' OR review_note IS NOT NULL"),
        _ck(
            t,
            "decision_key_valid",
            "decision_key IS NULL OR (length(decision_key) BETWEEN 1 AND 255 AND "
            "reviewed_by_staff_profile_id IS NOT NULL)",
        ),
        _fk(t, "session_id", "proctoring_sessions"),
        _fk(t, "reviewed_by_staff_profile_id", "role_profiles"),
        idx={"ix_proctoring_flags_session": "session_id"},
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
    for table, columns in DECISION_COLUMNS.items():
        op.execute(f"GRANT UPDATE ({columns}) ON {table} TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
