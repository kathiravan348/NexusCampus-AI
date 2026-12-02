"""M31 content assets, content items and learner attempts with tenant-bound references and forced RLS (NEX-282)."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0043_content"
down_revision: str | None = "0042_courses"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("content_assets", "content_items", "content_attempts")
WRITES = {"content_items": "INSERT, UPDATE"}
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
    t = "content_assets"
    op.create_table(
        t,
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("file_name", sa.String(length=200), nullable=False),
        sa.Column("content_type", sa.String(length=100), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("storage_key", sa.String(length=512), nullable=True),
        _stamp("created_at"),
        _id("id"),
        _id("tenant_id"),
        _check(t, "kind IN ('image', 'video', 'audio', 'document', 'package', 'captions')", "kind_valid"),
        _check(
            t,
            "btrim(file_name) NOT IN ('', '.', '..') AND file_name !~ '[/:[:cntrl:]]' AND "
            "strpos(file_name, chr(92)) = 0",
            "file_name_valid",
        ),
        _check(t, "length(btrim(content_type)) BETWEEN 1 AND 100", "content_type_valid"),
        _check(t, "size_bytes BETWEEN 1 AND 2000000000", "size_bytes_valid"),
        _check(t, "sha256 ~ '^[0-9a-f]{64}$'", "sha256_valid"),
        _check(t, "storage_key IS NULL OR length(btrim(storage_key)) BETWEEN 1 AND 512", "storage_key_valid"),
        _tenant(t),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{t}")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_content_assets_ref_tenant"),
    )
    op.create_index(op.f(f"ix_{t}_tenant_id"), t, ["tenant_id"], unique=False)

    t = "content_items"
    op.create_table(
        t,
        _id("institution_id"),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("language", sa.String(length=35), nullable=False),
        _ids("outcome_ids"),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("blocks", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        _id("asset_id", nullable=True),
        _ids("text_track_asset_ids"),
        sa.Column("package", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("duration_seconds", sa.Integer(), nullable=True),
        sa.Column("ai_assisted", sa.Boolean(), nullable=False),
        sa.Column("accessibility", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        _id("created_by_profile_id"),
        _stamp("created_at"),
        _stamp("updated_at"),
        _id("id"),
        _id("tenant_id"),
        _check(
            t,
            "kind IN ('lesson', 'video', 'audio', 'document', 'scorm12', 'scorm2004', 'xapi', 'cmi5')",
            "kind_valid",
        ),
        _check(t, "length(btrim(title)) BETWEEN 1 AND 200", "title_valid"),
        _check(t, "length(btrim(language)) BETWEEN 2 AND 35", "language_valid"),
        _ids_check(t, "outcome_ids", 20),
        _check(t, "status IN ('draft', 'in_review', 'published', 'archived')", "status_valid"),
        _check(t, "version >= 1", "version_positive"),
        _check(t, "(kind = 'lesson') = (blocks IS NOT NULL)", "blocks_kind_valid"),
        _check(
            t,
            "blocks IS NULL OR (jsonb_typeof(blocks) = 'array' AND jsonb_array_length(blocks) BETWEEN 1 AND 200)",
            "blocks_array",
        ),
        _check(t, "(kind IN ('video', 'audio', 'document')) = (asset_id IS NOT NULL)", "asset_kind_valid"),
        _ids_check(t, "text_track_asset_ids", 10),
        _check(t, "kind IN ('video', 'audio') OR cardinality(text_track_asset_ids) = 0", "text_tracks_kind_valid"),
        _check(
            t,
            "(kind IN ('scorm12', 'scorm2004', 'xapi', 'cmi5')) = (package IS NOT NULL)",
            "package_kind_valid",
        ),
        _check(t, "package IS NULL OR jsonb_typeof(package) = 'object'", "package_object"),
        _check(t, "duration_seconds IS NULL OR duration_seconds >= 0", "duration_valid"),
        _check(t, "accessibility IS NULL OR jsonb_typeof(accessibility) = 'object'", "accessibility_object"),
        _check(
            t,
            "status <> 'published' OR (accessibility IS NOT NULL AND jsonb_typeof(accessibility->'issues') = 'array' "
            "AND NOT (accessibility->'issues' @> '[{\"severity\": \"error\"}]'::jsonb))",
            "published_accessible",
        ),
        _check(t, "updated_at >= created_at", "updated_at_valid"),
        _fk(t, "institution_id", "institutions"),
        _fk(t, "asset_id", "content_assets"),
        _fk(t, "created_by_profile_id", "role_profiles"),
        _tenant(t),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{t}")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_content_items_ref_tenant"),
    )
    op.create_index(op.f(f"ix_{t}_tenant_id"), t, ["tenant_id"], unique=False)

    t = "content_attempts"
    op.create_table(
        t,
        _id("content_item_id"),
        _id("learner_id"),
        sa.Column("registration", sa.String(length=36), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("score_bps", sa.Integer(), nullable=True),
        sa.Column("time_spent_seconds", sa.Integer(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        _id("id"),
        _id("tenant_id"),
        _check(
            t,
            "registration ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'",
            "registration_valid",
        ),
        _check(t, "status IN ('incomplete', 'completed', 'passed', 'failed')", "status_valid"),
        _check(t, "score_bps IS NULL OR score_bps BETWEEN 0 AND 10000", "score_bps_valid"),
        _check(t, "time_spent_seconds >= 0", "time_spent_valid"),
        _check(t, "(status = 'incomplete') = (finished_at IS NULL)", "finished_at_status_valid"),
        _check(t, "finished_at IS NULL OR finished_at >= started_at", "finished_at_order_valid"),
        _fk(t, "content_item_id", "content_items"),
        _fk(t, "learner_id", "learners"),
        _tenant(t),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{t}")),
    )
    op.create_index("ix_content_attempts_item", t, ["content_item_id"], unique=False)
    op.create_index("ix_content_attempts_learner", t, ["learner_id"], unique=False)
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
