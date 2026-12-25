"""Allow a checked job to finish once."""

from alembic import op

revision = "0165_import_apply"
down_revision = "0164_import_preview"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("GRANT UPDATE (rollback_until) ON import_jobs TO nexus_app")
    op.execute("""ALTER POLICY preview_only ON import_jobs TO nexus_app
        USING (status IN ('uploaded','dry_run_ready'))
        WITH CHECK (preview_digest IS NOT NULL AND
          (status='dry_run_ready' OR (status='completed' AND rollback_until=updated_at)))""")


def downgrade() -> None:
    op.execute("""ALTER POLICY preview_only ON import_jobs TO nexus_app USING (true)
        WITH CHECK (status='dry_run_ready' AND preview_digest IS NOT NULL)""")
    op.execute("REVOKE UPDATE (rollback_until) ON import_jobs FROM nexus_app")
