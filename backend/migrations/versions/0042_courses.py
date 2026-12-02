"""M30 course spaces, modules, items, progress and discussions with tenant-bound references and forced RLS
(NEX-281)."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0042_courses"
down_revision: str | None = "0041_curriculum"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = (
    "course_spaces",
    "course_modules",
    "course_items",
    "course_progress",
    "discussion_threads",
    "discussion_posts",
)
WRITES = {"discussion_threads": "UPDATE", "discussion_posts": "INSERT"}
ID = sa.String(length=128)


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


def _tenant(table: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f(f"fk_{table}_tenant_id_tenants"))


def _check(table: str, sql: str, name: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(sql, name=op.f(f"ck_{table}_{name}"))


def _ids_check(table: str, column: str, limit: int) -> sa.CheckConstraint:
    return _check(table, f"m29_ids_valid({column}, {limit})", f"{column}_valid")


def _stamp(name: str) -> sa.Column[object]:
    return sa.Column(name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False)


def upgrade() -> None:
    t = "course_spaces"
    op.create_table(
        t,
        _id("institution_id"),
        sa.Column("kind", sa.String(length=16), nullable=False),
        _id("subject_offering_id", nullable=True),
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("summary", sa.Text(), nullable=True),
        _id("academic_year_id", nullable=True),
        _ids("staff_profile_ids"),
        _ids("class_group_ids"),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("starts_on", sa.Date(), nullable=True),
        sa.Column("ends_on", sa.Date(), nullable=True),
        sa.Column("self_enrol", sa.Boolean(), nullable=False),
        _stamp("created_at"),
        _stamp("updated_at"),
        _id("id"),
        _id("tenant_id"),
        _check(t, "kind IN ('class', 'course', 'community')", "kind_valid"),
        _check(t, "status IN ('draft', 'published', 'archived')", "status_valid"),
        _check(t, "(kind = 'class') = (subject_offering_id IS NOT NULL)", "offering_valid"),
        _check(t, "kind <> 'class' OR academic_year_id IS NOT NULL", "year_valid"),
        _check(t, "NOT self_enrol OR kind = 'course'", "self_enrol_valid"),
        _check(t, "ends_on >= starts_on", "dates_valid"),
        _check(t, "code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'", "code_valid"),
        _check(t, "length(btrim(title)) BETWEEN 1 AND 200", "title_valid"),
        _check(t, "length(summary) <= 2000", "summary_valid"),
        _check(t, "cardinality(staff_profile_ids) >= 1", "staff_present"),
        _ids_check(t, "staff_profile_ids", 20),
        _ids_check(t, "class_group_ids", 20),
        _check(t, "updated_at >= created_at", "updated_at_valid"),
        _fk(t, "institution_id", "institutions"),
        _fk(t, "subject_offering_id", "subject_offerings"),
        _fk(t, "academic_year_id", "academic_calendars"),
        _tenant(t),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{t}")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_course_spaces_ref_tenant"),
    )
    op.create_index(op.f(f"ix_{t}_tenant_id"), t, ["tenant_id"], unique=False)

    t = "course_modules"
    op.create_table(
        t,
        _id("course_space_id"),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("order", sa.Integer(), nullable=False),
        sa.Column("unlock_on", sa.Date(), nullable=True),
        _ids("prerequisite_module_ids"),
        _ids("outcome_ids"),
        _id("id"),
        _id("tenant_id"),
        _check(t, "length(btrim(title)) BETWEEN 1 AND 200", "title_valid"),
        _check(t, '"order" >= 1', "order_positive"),
        _check(t, "NOT (id = ANY(prerequisite_module_ids))", "not_own_prerequisite"),
        _ids_check(t, "prerequisite_module_ids", 10),
        _ids_check(t, "outcome_ids", 20),
        _fk(t, "course_space_id", "course_spaces"),
        _tenant(t),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{t}")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_course_modules_ref_tenant"),
        sa.UniqueConstraint("course_space_id", "order", name="uq_course_modules_space_order"),
    )
    op.create_index(op.f(f"ix_{t}_tenant_id"), t, ["tenant_id"], unique=False)

    t = "course_items"
    op.create_table(
        t,
        _id("module_id"),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("order", sa.Integer(), nullable=False),
        _id("ref_id", nullable=True),
        sa.Column("url", sa.Text(), nullable=True),
        sa.Column("required", sa.Boolean(), nullable=False),
        sa.Column("completion", sa.String(length=8), nullable=False),
        sa.Column("pass_mark_bps", sa.Integer(), nullable=True),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("published", sa.Boolean(), nullable=False),
        _id("id"),
        _id("tenant_id"),
        _check(
            t,
            "kind IN ('page', 'file', 'link', 'content', 'assignment', 'test', 'live_session', 'discussion')",
            "kind_valid",
        ),
        _check(t, "completion IN ('none', 'view', 'submit', 'pass')", "completion_valid"),
        _check(
            t,
            "(kind IN ('content', 'assignment', 'test', 'live_session', 'discussion')) = (ref_id IS NOT NULL)",
            "ref_valid",
        ),
        _check(t, "(kind = 'link') = (url IS NOT NULL)", "url_valid"),
        _check(t, "url ~ '^https://'", "url_https"),
        _check(
            t,
            "(completion <> 'submit' OR kind = 'assignment') "
            "AND (completion <> 'pass' OR kind IN ('test', 'content', 'assignment'))",
            "completion_kind_valid",
        ),
        _check(t, "(completion = 'pass') = (pass_mark_bps IS NOT NULL)", "pass_mark_valid"),
        _check(t, "pass_mark_bps BETWEEN 1 AND 10000", "pass_mark_range"),
        _check(t, "length(btrim(title)) BETWEEN 1 AND 200", "title_valid"),
        _check(t, '"order" >= 1', "order_positive"),
        _fk(t, "module_id", "course_modules"),
        _tenant(t),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{t}")),
    )
    op.create_index("ix_course_items_module", t, ["module_id"], unique=False)
    op.create_index(op.f(f"ix_{t}_tenant_id"), t, ["tenant_id"], unique=False)

    t = "course_progress"
    op.create_table(
        t,
        _id("tenant_id"),
        _id("course_space_id"),
        _id("learner_id"),
        _ids("completed_item_ids"),
        sa.Column("percent_bps", sa.Integer(), nullable=False),
        sa.Column("last_activity_at", sa.DateTime(timezone=True), nullable=True),
        _check(t, "percent_bps BETWEEN 0 AND 10000", "percent_valid"),
        _ids_check(t, "completed_item_ids", 1000),
        _fk(t, "course_space_id", "course_spaces"),
        _fk(t, "learner_id", "learners"),
        _tenant(t),
        sa.PrimaryKeyConstraint("course_space_id", "learner_id", name="pk_course_progress"),
    )
    op.create_index(op.f(f"ix_{t}_tenant_id"), t, ["tenant_id"], unique=False)

    t = "discussion_threads"
    op.create_table(
        t,
        _id("course_space_id"),
        sa.Column("title", sa.String(length=200), nullable=False),
        _id("author_profile_id"),
        sa.Column("pinned", sa.Boolean(), nullable=False),
        sa.Column("locked", sa.Boolean(), nullable=False),
        sa.Column("post_count", sa.Integer(), nullable=False),
        sa.Column("last_post_at", sa.DateTime(timezone=True), nullable=True),
        _stamp("created_at"),
        _id("id"),
        _id("tenant_id"),
        _check(t, "length(btrim(title)) BETWEEN 1 AND 200", "title_valid"),
        _check(t, "post_count >= 0", "post_count_valid"),
        _fk(t, "course_space_id", "course_spaces"),
        _fk(t, "author_profile_id", "role_profiles"),
        _tenant(t),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{t}")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_discussion_threads_ref_tenant"),
    )
    op.create_index("ix_discussion_threads_space", t, ["course_space_id"], unique=False)
    op.create_index(op.f(f"ix_{t}_tenant_id"), t, ["tenant_id"], unique=False)

    t = "discussion_posts"
    op.create_table(
        t,
        _id("thread_id"),
        _id("parent_post_id", nullable=True),
        _id("author_profile_id"),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("hidden", sa.Boolean(), nullable=False),
        _id("hidden_by_profile_id", nullable=True),
        _stamp("created_at"),
        sa.Column("edited_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("client_id", sa.String(length=128), nullable=True),
        _id("id"),
        _id("tenant_id"),
        _check(t, "parent_post_id <> id", "parent_not_self"),
        _check(t, "hidden = (hidden_by_profile_id IS NOT NULL)", "hidden_by_valid"),
        _check(t, "edited_at >= created_at", "edited_at_valid"),
        _check(t, "length(btrim(body)) BETWEEN 1 AND 5000", "body_valid"),
        _check(t, "length(client_id) BETWEEN 1 AND 128", "client_id_valid"),
        _fk(t, "thread_id", "discussion_threads"),
        _fk(t, "parent_post_id", "discussion_posts"),
        _fk(t, "author_profile_id", "role_profiles"),
        _fk(t, "hidden_by_profile_id", "role_profiles"),
        _tenant(t),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{t}")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_discussion_posts_ref_tenant"),
        sa.UniqueConstraint("author_profile_id", "client_id", name="uq_discussion_posts_author_client"),
    )
    op.create_index("ix_discussion_posts_thread", t, ["thread_id", "created_at"], unique=False)
    op.create_index(op.f(f"ix_{t}_tenant_id"), t, ["tenant_id"], unique=False)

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
