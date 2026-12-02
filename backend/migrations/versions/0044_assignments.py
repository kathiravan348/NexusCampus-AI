"""M32 assignments, submissions, feedback, AI marking suggestions, peer reviews and originality signals with
tenant-bound references and forced RLS (NEX-283)."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql
from sqlalchemy.sql.schema import SchemaItem

revision: str = "0044_assignments"
down_revision: str | None = "0043_content"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = (
    "assignments",
    "assignment_submissions",
    "submission_feedback",
    "ai_marking_suggestions",
    "peer_reviews",
    "originality_signals",
)
WRITES = {"assignment_submissions": "INSERT, UPDATE"}
ID = sa.String(length=128)
UUID_REGEX = "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"


def _id(name: str, nullable: bool = False) -> sa.Column[str]:
    return sa.Column(name, ID, nullable=nullable)


def _ids(name: str) -> sa.Column[list[str]]:
    return sa.Column(name, postgresql.ARRAY(ID), nullable=False)


def _fk(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column, "tenant_id"],
        [f"{target}.id", f"{target}.tenant_id"],
        name=op.f(f"fk_{table}_{column}_tenant_id_{target}"),
    )


def _table(name: str, *items: SchemaItem) -> None:
    op.create_table(
        name,
        *items,
        _id("id"),
        _id("tenant_id"),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f(f"fk_{name}_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{name}")),
    )
    op.create_index(op.f(f"ix_{name}_tenant_id"), name, ["tenant_id"], unique=False)


def _check(table: str, sql: str, name: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(sql, name=op.f(f"ck_{table}_{name}"))


def _ids_check(table: str, column: str, limit: int) -> sa.CheckConstraint:
    return _check(table, f"m29_ids_valid({column}, {limit})", f"{column}_valid")


def _stamp(name: str) -> sa.Column[object]:
    return sa.Column(name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False)


def _jsonb(name: str, nullable: bool = True) -> sa.Column[object]:
    return sa.Column(name, postgresql.JSONB(astext_type=sa.Text()), nullable=nullable)


def _marks_check(table: str, col: str) -> sa.CheckConstraint:
    return _check(table, f"{col} IS NULL OR ({col} >= 0 AND {col} * 2 = trunc({col} * 2))", f"{col}_valid")


def _obj_check(table: str, col: str) -> sa.CheckConstraint:
    return _check(table, f"{col} IS NULL OR jsonb_typeof({col}) = 'object'", f"{col}_valid")


def upgrade() -> None:
    t = "assignments"
    _table(
        t,
        _id("course_space_id"),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("instructions", sa.Text(), nullable=False),
        _ids("outcome_ids"),
        _id("assessment_id", nullable=True),
        _id("rubric_id", nullable=True),
        sa.Column("max_marks", sa.Numeric(precision=7, scale=1), nullable=True),
        sa.Column("submission_kinds", postgresql.ARRAY(sa.String(length=16)), nullable=False),
        sa.Column("open_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("late_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("group_work", sa.Boolean(), nullable=False),
        _jsonb("peer_review"),
        sa.Column("originality_check", sa.Boolean(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        _id("created_by_staff_profile_id"),
        _stamp("created_at"),
        _stamp("updated_at"),
        _check(t, "length(btrim(title)) BETWEEN 1 AND 200", "title_valid"),
        _check(t, "length(instructions) <= 10000", "instructions_valid"),
        _ids_check(t, "outcome_ids", 20),
        _check(
            t,
            "max_marks IS NULL OR (max_marks BETWEEN 1 AND 1000 AND max_marks * 2 = trunc(max_marks * 2))",
            "max_marks_valid",
        ),
        _check(
            t,
            "cardinality(submission_kinds) BETWEEN 1 AND 5 AND "
            "submission_kinds <@ ARRAY['text', 'file', 'audio', 'photo', 'link']::varchar[] AND "
            "m29_ids_valid(submission_kinds, 5)",
            "submission_kinds_valid",
        ),
        _check(t, "due_at > open_at", "due_after_open"),
        _check(t, "late_until IS NULL OR late_until >= due_at", "late_until_valid"),
        _check(
            t,
            "peer_review IS NULL OR (jsonb_typeof(peer_review) = 'object' AND "
            "jsonb_typeof(peer_review->'reviewsPerSubmission') = 'number' AND "
            "jsonb_typeof(peer_review->'anonymous') = 'boolean' AND "
            "jsonb_typeof(peer_review->'dueAt') = 'string')",
            "peer_review_valid",
        ),
        _check(t, "status IN ('draft', 'published', 'closed', 'archived')", "status_valid"),
        _check(t, "updated_at >= created_at", "updated_at_valid"),
        _fk(t, "course_space_id", "course_spaces"),
        _fk(t, "assessment_id", "assessments"),
        _fk(t, "rubric_id", "rubrics"),
        _fk(t, "created_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_assignments_ref_tenant"),
    )
    op.create_index("ix_assignments_space", t, ["course_space_id"], unique=False)

    t = "assignment_submissions"
    _table(
        t,
        _id("assignment_id"),
        _id("learner_id"),
        _ids("group_learner_ids"),
        sa.Column("attempt", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("text", sa.Text(), nullable=True),
        _jsonb("files", nullable=False),
        sa.Column("link_url", sa.Text(), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("client_id", sa.String(length=36), nullable=False),
        _id("device_id", nullable=True),
        _stamp("created_at"),
        _stamp("updated_at"),
        _ids_check(t, "group_learner_ids", 10),
        _check(t, "NOT (learner_id = ANY(group_learner_ids))", "group_excludes_learner"),
        _check(t, "attempt >= 1", "attempt_positive"),
        _check(t, "status IN ('draft', 'submitted', 'late', 'returned', 'resubmission_requested')", "status_valid"),
        _check(t, "text IS NULL OR length(text) <= 20000", "text_valid"),
        _check(t, "jsonb_typeof(files) = 'array' AND jsonb_array_length(files) <= 10", "files_valid"),
        _check(t, "link_url IS NULL OR link_url ~ '^https://'", "link_url_https"),
        _check(t, "(status = 'draft') = (submitted_at IS NULL)", "submitted_at_valid"),
        _check(
            t,
            "status = 'draft' OR (text IS NOT NULL AND text ~ '\\S') OR jsonb_array_length(files) > 0 "
            "OR link_url IS NOT NULL",
            "content_present",
        ),
        _check(t, f"client_id ~ '{UUID_REGEX}'", "client_id_valid"),
        _check(t, "updated_at >= created_at", "updated_at_valid"),
        _fk(t, "assignment_id", "assignments"),
        _fk(t, "learner_id", "learners"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_assignment_submissions_ref_tenant"),
        sa.UniqueConstraint("assignment_id", "learner_id", "attempt", name="uq_assignment_submissions_attempt"),
        sa.UniqueConstraint(
            "assignment_id", "learner_id", "client_id", name="uq_assignment_submissions_learner_client"
        ),
    )
    op.create_index("ix_assignment_submissions_assignment", t, ["assignment_id"], unique=False)
    op.create_index("ix_assignment_submissions_learner", t, ["learner_id"], unique=False)

    t = "submission_feedback"
    _table(
        t,
        _id("submission_id"),
        sa.Column("marks", sa.Numeric(precision=7, scale=1), nullable=True),
        _jsonb("rubric_scores"),
        sa.Column("comment", sa.Text(), nullable=True),
        _id("marked_by_staff_profile_id"),
        sa.Column("marked_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("released_at", sa.DateTime(timezone=True), nullable=True),
        _marks_check(t, "marks"),
        _obj_check(t, "rubric_scores"),
        _check(t, "comment IS NULL OR length(comment) <= 5000", "comment_valid"),
        _check(t, "released_at IS NULL OR released_at >= marked_at", "released_at_valid"),
        _fk(t, "submission_id", "assignment_submissions"),
        _fk(t, "marked_by_staff_profile_id", "role_profiles"),
    )
    op.create_index("ix_submission_feedback_submission", t, ["submission_id"], unique=False)

    t = "ai_marking_suggestions"
    _table(
        t,
        _id("submission_id"),
        sa.Column("ai_generated", sa.Boolean(), nullable=False),
        sa.Column("tier", sa.String(length=16), nullable=False),
        sa.Column("suggested_marks", sa.Numeric(precision=7, scale=1), nullable=True),
        _jsonb("suggested_rubric_scores"),
        sa.Column("reasons", postgresql.ARRAY(sa.Text()), nullable=False),
        _stamp("created_at"),
        sa.Column("decision", sa.String(length=16), nullable=False),
        _id("decided_by_staff_profile_id", nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        _check(t, "ai_generated IS TRUE", "ai_generated_true"),
        _check(t, "tier IN ('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')", "tier_valid"),
        _marks_check(t, "suggested_marks"),
        _obj_check(t, "suggested_rubric_scores"),
        _check(t, "cardinality(reasons) BETWEEN 1 AND 10 AND coalesce(array_ndims(reasons), 1) = 1", "reasons_valid"),
        _check(t, "decision IN ('pending', 'accepted', 'edited', 'rejected')", "decision_valid"),
        _check(
            t,
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL) AND "
            "(decision <> 'pending') = (decided_at IS NOT NULL)",
            "decision_fields_valid",
        ),
        _check(t, "decided_at IS NULL OR decided_at >= created_at", "decided_at_valid"),
        _fk(t, "submission_id", "assignment_submissions"),
        _fk(t, "decided_by_staff_profile_id", "role_profiles"),
    )
    op.create_index("ix_ai_marking_suggestions_submission", t, ["submission_id"], unique=False)

    t = "peer_reviews"
    _table(
        t,
        _id("assignment_id"),
        _id("submission_id"),
        _id("reviewer_learner_id"),
        sa.Column("anonymous", sa.Boolean(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        _jsonb("rubric_scores"),
        sa.Column("comment", sa.Text(), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        _check(t, "status IN ('assigned', 'submitted')", "status_valid"),
        _obj_check(t, "rubric_scores"),
        _check(t, "comment IS NULL OR length(comment) <= 2000", "comment_valid"),
        _check(t, "(status = 'submitted') = (submitted_at IS NOT NULL)", "submitted_at_valid"),
        _fk(t, "assignment_id", "assignments"),
        _fk(t, "submission_id", "assignment_submissions"),
        _fk(t, "reviewer_learner_id", "learners"),
    )
    op.create_index("ix_peer_reviews_submission", t, ["submission_id"], unique=False)

    t = "originality_signals"
    _table(
        t,
        _id("submission_id"),
        sa.Column("provider", sa.String(length=32), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("similarity_bps", sa.Integer(), nullable=True),
        sa.Column("external_id", sa.String(length=200), nullable=True),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=True),
        _check(t, "provider ~ '^[a-z][a-z0-9_-]{1,31}$'", "provider_valid"),
        _check(t, "status IN ('pending', 'ready', 'failed', 'not_configured')", "status_valid"),
        _check(t, "similarity_bps IS NULL OR similarity_bps BETWEEN 0 AND 10000", "similarity_bps_range"),
        _check(t, "(status = 'ready') = (similarity_bps IS NOT NULL)", "similarity_bps_status_valid"),
        _check(t, "external_id IS NULL OR length(btrim(external_id)) BETWEEN 1 AND 200", "external_id_valid"),
        _check(t, "(status IN ('ready', 'failed')) = (checked_at IS NOT NULL)", "checked_at_valid"),
        _fk(t, "submission_id", "assignment_submissions"),
    )
    op.create_index("ix_originality_signals_submission", t, ["submission_id"], unique=False)

    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    for table, rights in WRITES.items():
        op.execute(f"GRANT {rights} ON {table} TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
