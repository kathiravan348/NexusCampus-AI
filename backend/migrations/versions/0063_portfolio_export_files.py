"""Private object keys and scoped writes for M91 portfolio exports."""

import sqlalchemy as sa
from alembic import op

revision = "0063_portfolio_export_files"
down_revision = "0062_content_asset_files"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("portfolio_exports", sa.Column("storage_key", sa.Text(), nullable=True))
    op.create_check_constraint("storage_key_valid", "portfolio_exports", "length(storage_key) <= 512")
    op.execute("GRANT INSERT ON portfolio_exports TO nexus_app")
    op.execute("GRANT UPDATE (status, ready_at, expires_at, storage_key) ON portfolio_exports TO nexus_app")


def downgrade() -> None:
    op.execute("REVOKE UPDATE (status, ready_at, expires_at, storage_key) ON portfolio_exports FROM nexus_app")
    op.execute("REVOKE INSERT ON portfolio_exports FROM nexus_app")
    op.drop_constraint("storage_key_valid", "portfolio_exports", type_="check")
    op.drop_column("portfolio_exports", "storage_key")
