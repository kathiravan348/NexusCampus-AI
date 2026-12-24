"""Positions and staff records can be created in the app (NEX-790)."""

from alembic import op

revision = "0157_staff_writes"
down_revision = "0156_structure_writes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("GRANT INSERT ON positions, staff_employments TO nexus_app")


def downgrade() -> None:
    op.execute("REVOKE INSERT ON positions, staff_employments FROM nexus_app")
