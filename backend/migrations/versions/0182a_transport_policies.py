"""Align Stage 9 tenant policy names with the platform security inventory."""

from alembic import op

revision = "0182a_transport_policies"
down_revision = "0182_bus_checks"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER POLICY leader_tenant ON bus_leader_marks RENAME TO tenant_isolation")
    op.execute("ALTER POLICY crew_scope ON bus_crew_reports RENAME TO tenant_isolation")


def downgrade() -> None:
    op.execute("ALTER POLICY tenant_isolation ON bus_crew_reports RENAME TO crew_scope")
    op.execute("ALTER POLICY tenant_isolation ON bus_leader_marks RENAME TO leader_tenant")
