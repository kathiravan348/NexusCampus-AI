"""Private storage keys and upload state for M91 media items."""

import sqlalchemy as sa
from alembic import op

revision = "0061_media_files"
down_revision = "0060_credentials"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("media_items", sa.Column("storage_key", sa.Text(), nullable=True))
    op.add_column("media_items", sa.Column("upload_state", sa.String(7), server_default="stored", nullable=False))
    op.create_check_constraint("storage_key_valid", "media_items", "length(storage_key) <= 512")
    op.create_check_constraint("upload_state_valid", "media_items", "upload_state IN ('pending', 'stored')")
    op.create_check_constraint("pending_has_key", "media_items", "upload_state <> 'pending' OR storage_key IS NOT NULL")
    op.execute("GRANT INSERT ON media_items TO nexus_app")
    op.execute("GRANT UPDATE (upload_state, status, storage_key) ON media_items TO nexus_app")


def downgrade() -> None:
    op.execute("REVOKE UPDATE (upload_state, status, storage_key) ON media_items FROM nexus_app")
    op.execute("REVOKE INSERT ON media_items FROM nexus_app")
    op.drop_constraint("pending_has_key", "media_items", type_="check")
    op.drop_constraint("upload_state_valid", "media_items", type_="check")
    op.drop_constraint("storage_key_valid", "media_items", type_="check")
    op.drop_column("media_items", "upload_state")
    op.drop_column("media_items", "storage_key")
