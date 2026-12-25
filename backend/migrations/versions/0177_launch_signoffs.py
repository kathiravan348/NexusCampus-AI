"""An institution signs off the steps of its launch (NEX-817, D326). The audit log holds who signed."""

import sqlalchemy as sa
from alembic import op

revision = "0177_launch_signoffs"
down_revision = "0176_rollover_discard"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "launch_signoffs",
        sa.Column("institution_id", sa.String(128), primary_key=True),
        sa.Column("step", sa.String(16), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False, index=True),
        sa.Column("signed_on", sa.Date(), nullable=False),
        sa.ForeignKeyConstraint(["institution_id", "tenant_id"], ["institutions.id", "institutions.tenant_id"]),
        sa.CheckConstraint("step IN ('imports','training','firstRollCall','firstBilling')", name="step_valid"),
    )
    op.execute("ALTER TABLE launch_signoffs ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE launch_signoffs FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_isolation ON launch_signoffs "
        "USING (tenant_id = current_setting('app.tenant_id', true)) "
        "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
    )
    op.execute("REVOKE ALL ON launch_signoffs FROM nexus_app")
    op.execute("GRANT SELECT, INSERT, DELETE ON launch_signoffs TO nexus_app")


def downgrade() -> None:
    op.drop_table("launch_signoffs")
