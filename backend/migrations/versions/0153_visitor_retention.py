"""Let the clean-up remove visitor passes and photos, and nothing younger than a year (NEX-783, D305)."""

from alembic import op

revision = "0153_visitor_retention"
down_revision = "0152_sustainability"
branch_labels = None
depends_on = None

# The shortest retention time of any privacy rule is 365 days (`m06/packs.py`); the day is for time zones.
_YEAR = "now() - interval '364 days'"


def upgrade() -> None:
    op.execute("GRANT DELETE ON visitor_passes, visitor_photos TO nexus_app")
    op.execute(
        "CREATE POLICY only_old ON visitor_passes AS RESTRICTIVE FOR DELETE "
        f"USING (status <> 'checked_in' AND greatest(expected_to, checked_out_at) < {_YEAR})"
    )
    op.execute(f"CREATE POLICY only_old ON visitor_photos AS RESTRICTIVE FOR DELETE USING (created_at < {_YEAR})")


def downgrade() -> None:
    op.execute("DROP POLICY only_old ON visitor_photos")
    op.execute("DROP POLICY only_old ON visitor_passes")
    op.execute("REVOKE DELETE ON visitor_passes, visitor_photos FROM nexus_app")
