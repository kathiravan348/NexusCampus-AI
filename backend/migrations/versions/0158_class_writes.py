"""Class groups can be changed, and subject offerings created, changed and removed (NEX-791)."""

from alembic import op

revision = "0158_class_writes"
down_revision = "0157_staff_writes"
branch_labels = None
depends_on = None

GRANTS = (
    "UPDATE (campus_id, year_level_id, kind, code, name, capacity, homeroom_staff_profile_id, updated_at) "
    "ON class_groups",
    "INSERT, DELETE ON subject_offerings",
    "UPDATE (period_id, staff_profile_ids, weekly_periods, updated_at) ON subject_offerings",
)


def upgrade() -> None:
    for grant in GRANTS:
        op.execute(f"GRANT {grant} TO nexus_app")


def downgrade() -> None:
    for grant in GRANTS:
        op.execute(f"REVOKE {grant} FROM nexus_app")
