"""Upload state and scoped writes for M31 content asset files."""

import sqlalchemy as sa
from alembic import op

revision = "0062_content_asset_files"
down_revision = "0061_media_files"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("content_assets", sa.Column("upload_state", sa.String(7), server_default="stored", nullable=False))
    op.create_check_constraint("upload_state_valid", "content_assets", "upload_state IN ('pending', 'stored')")
    op.create_check_constraint(
        "pending_has_key", "content_assets", "upload_state <> 'pending' OR storage_key IS NOT NULL"
    )
    op.execute("GRANT INSERT ON content_assets TO nexus_app")
    op.execute("GRANT UPDATE (upload_state, storage_key) ON content_assets TO nexus_app")


def downgrade() -> None:
    op.execute("REVOKE UPDATE (upload_state, storage_key) ON content_assets FROM nexus_app")
    op.execute("REVOKE INSERT ON content_assets FROM nexus_app")
    op.drop_constraint("pending_has_key", "content_assets", type_="check")
    op.drop_constraint("upload_state_valid", "content_assets", type_="check")
    op.drop_column("content_assets", "upload_state")
