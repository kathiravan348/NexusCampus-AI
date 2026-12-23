"""M74 report files: what the worker has to do, and which schedule asked for a run (NEX-688).

`nexus_report_tenants()` (SECURITY DEFINER, owner-owned) returns only the ids of tenants with a file to make, a schedule
that is due or a file to delete; the worker then works in each tenant's own transaction under Row-Level Security.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0136_report_jobs"
down_revision: str | None = "0135_reporting"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("report_runs", sa.Column("schedule_id", sa.String(128), nullable=True))
    # The place of a file is on record before the upload, so a file that was cut off is deleted too.
    op.drop_constraint("ck_report_runs_storage", "report_runs")
    op.create_check_constraint(
        op.f("ck_report_runs_storage"),
        "report_runs",
        "storage_key IS NULL OR (format <> 'screen' AND status <> 'queued')",
    )
    op.execute(
        "CREATE FUNCTION nexus_report_tenants() RETURNS SETOF varchar LANGUAGE sql STABLE SECURITY DEFINER "
        "SET search_path = public AS $$ "
        "SELECT tenant_id FROM report_runs WHERE status IN ('queued', 'running') "
        "UNION SELECT tenant_id FROM report_runs "
        "WHERE storage_key IS NOT NULL AND (status = 'failed' OR finished_at < now() - interval '7 days') "
        "UNION SELECT tenant_id FROM report_schedules WHERE active AND next_run_at <= now() $$"
    )
    op.execute("REVOKE ALL ON FUNCTION nexus_report_tenants() FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION nexus_report_tenants() TO nexus_app")


def downgrade() -> None:
    op.execute("DROP FUNCTION nexus_report_tenants()")
    op.execute("UPDATE report_runs SET storage_key = NULL WHERE file_id IS NULL")
    op.drop_constraint("ck_report_runs_storage", "report_runs")
    op.create_check_constraint(
        op.f("ck_report_runs_storage"), "report_runs", "storage_key IS NULL OR file_id IS NOT NULL"
    )
    op.drop_column("report_runs", "schedule_id")
