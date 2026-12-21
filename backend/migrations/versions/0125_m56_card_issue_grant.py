"""Allow campus card issuance."""

from alembic import op

revision = "0125_m56_card_issue_grant"
down_revision = "0124_m62_pia_files"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("GRANT INSERT ON campus_cards TO nexus_app")


def downgrade() -> None:
    op.execute("REVOKE INSERT ON campus_cards FROM nexus_app")
