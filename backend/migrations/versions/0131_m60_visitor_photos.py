"""Keep one private photo per visitor pass (D126, D280)."""

import sqlalchemy as sa
from alembic import op

revision = "0131_m60_visitor_photos"
down_revision = "0130_m52_offline_trips"
branch_labels = None
depends_on = None

_TABLE = "visitor_photos"


def _check(name: str, condition: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(condition, name=op.f(f"ck_{_TABLE}_{name}"))


def _ref(column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column, "tenant_id"],
        [f"{target}.id", f"{target}.tenant_id"],
        name=op.f(f"fk_{_TABLE}_{column}_tenant_id_{target}"),
    )


def upgrade() -> None:
    op.create_table(
        _TABLE,
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("pass_id", sa.String(128), nullable=False),
        sa.Column("content_type", sa.Text(), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.Text(), nullable=False),
        sa.Column("object_key", sa.Text(), nullable=False),
        sa.Column("uploaded_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("removed_at", sa.DateTime(timezone=True), nullable=True),
        _ref("pass_id", "visitor_passes"),
        _ref("uploaded_by_staff_profile_id", "role_profiles"),
        _check("file_id", "id ~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'"),
        _check("size", "size_bytes BETWEEN 1 AND 5242880"),
        _check("sha256", "sha256 ~ '^[a-f0-9]{64}$'"),
        _check("content_type", "content_type IN ('image/jpeg', 'image/png')"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_visitor_photos_ref_tenant"),
    )
    op.create_index("ix_visitor_photos_tenant_id", _TABLE, ["tenant_id"])
    op.create_index("ix_visitor_photos_tenant_pass_id", _TABLE, ["tenant_id", "pass_id"])
    op.execute(f"ALTER TABLE {_TABLE} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {_TABLE} FORCE ROW LEVEL SECURITY")
    op.execute(
        f"CREATE POLICY tenant_isolation ON {_TABLE} "
        "USING (tenant_id = current_setting('app.tenant_id', true)) "
        "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE (completed_at, removed_at) ON {_TABLE} TO nexus_app")
    op.execute("GRANT UPDATE (photo_file_id) ON visitor_passes TO nexus_app")


def downgrade() -> None:
    op.execute("REVOKE UPDATE (photo_file_id) ON visitor_passes FROM nexus_app")
    op.execute("UPDATE visitor_passes SET photo_file_id = NULL WHERE photo_file_id IS NOT NULL")
    op.drop_table(_TABLE)
