"""Grant the app permission to update out-pass gate timestamps."""

from alembic import op

revision = "0120_m53_out_pass_gate_grants"
down_revision = "0119_stage6_safety_hardening"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("GRANT UPDATE (left_at, returned_at) ON out_passes TO nexus_app")


def downgrade() -> None:
    op.execute("REVOKE UPDATE (left_at, returned_at) ON out_passes FROM nexus_app")
