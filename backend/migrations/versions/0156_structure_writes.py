"""Programs, year levels and subjects can be created and changed in the app (NEX-789)."""

from alembic import op

revision = "0156_structure_writes"
down_revision = "0155_first_calendar"
branch_labels = None
depends_on = None

GRANTS = (
    "INSERT ON programs, year_levels, subjects",
    "UPDATE (code, name, kind, duration_years, active, updated_at) ON programs",
    'UPDATE (code, name, "order") ON year_levels',
    "DELETE ON year_levels",
    "UPDATE (code, name, kind, credits, active, updated_at) ON subjects",
)


def upgrade() -> None:
    for grant in GRANTS:
        op.execute(f"GRANT {grant} TO nexus_app")


def downgrade() -> None:
    for grant in GRANTS:
        op.execute(f"REVOKE {grant} FROM nexus_app")
