"""Allow wallet opening."""

from alembic import op

revision = "0126_m56_wallet_open_grant"
down_revision = "0125_m56_card_issue_grant"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("GRANT INSERT ON wallets TO nexus_app")


def downgrade() -> None:
    op.execute("REVOKE INSERT ON wallets FROM nexus_app")
