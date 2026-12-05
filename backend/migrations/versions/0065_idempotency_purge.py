"""Index idempotency_keys by (tenant_id, created_at) and purge rows older than 24 h (D133)."""

from alembic import op

revision = "0065_idempotency_purge"
down_revision = "0064_seal_inclusion"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index("ix_idempotency_keys_tenant_created", "idempotency_keys", ["tenant_id", "created_at"])
    # Fail if the migration connection cannot inspect all rows under forced RLS.
    op.execute("SET LOCAL row_security = off")
    op.execute("DELETE FROM idempotency_keys WHERE created_at < now() - interval '24 hours'")
    op.execute("SET LOCAL row_security = on")


def downgrade() -> None:
    op.drop_index("ix_idempotency_keys_tenant_created", table_name="idempotency_keys")
