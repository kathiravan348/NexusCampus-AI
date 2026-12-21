"""M62 restricted PIA file metadata."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0124_m62_pia_files"
down_revision: str | None = "0123_m62_incident_escalation"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None
ID_LENGTH = 128


def _ref(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column, "tenant_id"],
        [f"{target}.id", f"{target}.tenant_id"],
        name=op.f(f"fk_{table}_{column}_tenant_id_{target}"),
    )


def upgrade() -> None:
    table = "wellbeing_files"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("purpose", sa.Text(), nullable=False),
        sa.Column("content_type", sa.Text(), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.Text(), nullable=False),
        sa.Column("object_key", sa.Text(), nullable=False),
        sa.Column("uploaded_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        _ref(table, "uploaded_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("id ~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'", name=op.f("ck_wellbeing_files_file_id")),
        sa.CheckConstraint("size_bytes BETWEEN 1 AND 10485760", name=op.f("ck_wellbeing_files_size")),
        sa.CheckConstraint("sha256 ~ '^[a-f0-9]{64}$'", name=op.f("ck_wellbeing_files_sha256")),
        sa.CheckConstraint("purpose IN ('pia')", name=op.f("ck_wellbeing_files_purpose")),
        sa.CheckConstraint(
            "content_type IN ('application/pdf', 'image/jpeg', 'image/png')",
            name=op.f("ck_wellbeing_files_content_type"),
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_wellbeing_files_ref_tenant"),
    )

    op.execute("ALTER TABLE wellbeing_files ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE wellbeing_files FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_isolation ON wellbeing_files "
        "USING (tenant_id = current_setting('app.tenant_id', true)) "
        "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
    )
    op.execute("GRANT SELECT, INSERT ON wellbeing_files TO nexus_app")
    op.execute("GRANT UPDATE (completed_at) ON wellbeing_files TO nexus_app")


def downgrade() -> None:
    op.drop_table("wellbeing_files")
