"""M75 workers: which tenants have a webhook delivery to send or to clear, or a sync to run (NEX-692, D292).

`nexus_webhook_tenants()` and `nexus_sync_tenants()` (SECURITY DEFINER, owner-owned) return only tenant ids; the
worker then works in each tenant's own transaction under Row-Level Security.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0140_webhook_worker"
down_revision: str | None = "0139_public_api"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "CREATE FUNCTION nexus_webhook_tenants() RETURNS SETOF varchar LANGUAGE sql STABLE SECURITY DEFINER "
        "SET search_path = public AS $$ "
        "SELECT d.tenant_id FROM webhook_deliveries d JOIN webhook_subscriptions s ON s.id = d.subscription_id "
        "WHERE d.next_attempt_at <= now() AND s.status = 'active' "
        "UNION SELECT tenant_id FROM webhook_deliveries "
        "WHERE next_attempt_at IS NULL AND created_at < now() - interval '30 days' $$"
    )
    op.execute(
        "CREATE FUNCTION nexus_sync_tenants() RETURNS SETOF varchar LANGUAGE sql STABLE SECURITY DEFINER "
        "SET search_path = public AS $$ "
        "SELECT DISTINCT tenant_id FROM integration_sync_jobs WHERE status = 'queued' "
        "OR (status = 'running' AND started_at < now() - interval '1 hour') $$"
    )
    for name in ("nexus_webhook_tenants", "nexus_sync_tenants"):
        op.execute(f"REVOKE ALL ON FUNCTION {name}() FROM PUBLIC")
        op.execute(f"GRANT EXECUTE ON FUNCTION {name}() TO nexus_app")


def downgrade() -> None:
    op.execute("DROP FUNCTION nexus_sync_tenants()")
    op.execute("DROP FUNCTION nexus_webhook_tenants()")
