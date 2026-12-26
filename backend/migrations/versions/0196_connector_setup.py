"""Store settings tested by the installed adapter and prevent duplicate retries."""

from alembic import op

revision = "0196_connector_setup"
down_revision = "0195_gate_pickup"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""ALTER TABLE integration_connections ADD COLUMN test_id varchar(128),
        ADD COLUMN tested_at timestamptz, ADD COLUMN silence_minutes integer
        CHECK (silence_minutes BETWEEN 1 AND 525600)""")
    op.execute("GRANT UPDATE(test_id,tested_at,silence_minutes) ON integration_connections TO nexus_app")
    op.execute("""ALTER TABLE integration_sync_jobs ADD COLUMN retry_of varchar(128),
        ADD CONSTRAINT uq_sync_retry UNIQUE(tenant_id,retry_of)""")


def downgrade() -> None:
    op.execute("ALTER TABLE integration_sync_jobs DROP COLUMN retry_of")
    op.execute(
        "ALTER TABLE integration_connections DROP COLUMN test_id,DROP COLUMN tested_at,DROP COLUMN silence_minutes"
    )
