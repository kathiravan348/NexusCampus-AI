"""Allow staff to store safe dry run metadata only."""

from alembic import op

revision = "0164_import_preview"
down_revision = "0163_placement"
branch_labels = None
depends_on = None

RIGHTS = {
    "import_jobs": "UPDATE (preview_digest,status,total_rows,valid_rows,error_rows,updated_at)",
    "column_mappings": "INSERT (job_id,tenant_id,columns)",
    "import_row_issues": 'INSERT (id,tenant_id,job_id,row_number,"column",severity,code,message_key)',
}


def upgrade() -> None:
    op.execute("ALTER TABLE import_jobs ADD COLUMN preview_digest varchar(64)")
    for table, rights in RIGHTS.items():
        op.execute(f"GRANT {rights} ON {table} TO nexus_app")
    op.execute("""CREATE POLICY preview_only ON import_jobs AS RESTRICTIVE FOR UPDATE TO nexus_app
        WITH CHECK (status='dry_run_ready' AND preview_digest IS NOT NULL)""")


def downgrade() -> None:
    op.execute("DROP POLICY preview_only ON import_jobs")
    for table, rights in RIGHTS.items():
        op.execute(f"REVOKE {rights} ON {table} FROM nexus_app")
    op.execute("ALTER TABLE import_jobs DROP COLUMN preview_digest")
