"""M75 public API: find a client before its tenant is known; audit entries name an API client (NEX-691, D291).

`nexus_api_client_tenant()` (SECURITY DEFINER, owner-owned) returns only the tenant and row id of a client id; the
secret is then checked in that tenant's own transaction under Row-Level Security.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0139_public_api"
down_revision: str | None = "0138_integrations_hub"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

KIND = "ck_audit_events_actor_kind_known"


def upgrade() -> None:
    op.drop_constraint(op.f(KIND), "audit_events")
    op.create_check_constraint(
        op.f(KIND), "audit_events", "actor_kind IN ('user', 'system', 'provider_grant', 'api_client')"
    )
    op.execute(
        "CREATE FUNCTION nexus_api_client_tenant(wanted text) RETURNS TABLE (id varchar, tenant_id varchar) "
        "LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ "
        "SELECT c.id, c.tenant_id FROM api_clients c WHERE c.client_id = wanted $$"
    )
    op.execute("REVOKE ALL ON FUNCTION nexus_api_client_tenant(text) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION nexus_api_client_tenant(text) TO nexus_app")


def downgrade() -> None:
    op.execute("DROP FUNCTION nexus_api_client_tenant(text)")
    op.drop_constraint(op.f(KIND), "audit_events")
    # Entries are never changed or removed, so older ones that name a client stay as they are.
    op.execute(
        f"ALTER TABLE audit_events ADD CONSTRAINT {KIND} "
        "CHECK (actor_kind IN ('user', 'system', 'provider_grant')) NOT VALID"
    )
