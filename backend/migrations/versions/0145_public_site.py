"""M78 finding a public website for a visitor (NEX-697, D297).

A visitor has no tenant. The function says only which tenant a site that is online belongs to, by its id or by a name
whose proof was checked; the page itself is then read inside that tenant's row security.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0145_public_site"
down_revision: str | None = "0144_website"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("""
        CREATE FUNCTION nexus_public_site(wanted_id text, wanted_host text)
        RETURNS TABLE (site_id varchar, tenant_id varchar)
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
            SELECT w.id, w.tenant_id FROM public.websites w
            WHERE w.status = 'published'
              AND (w.id = wanted_id OR (w.custom_domain = wanted_host AND w.domain_verified_at IS NOT NULL))
        $$""")
    op.execute("REVOKE ALL ON FUNCTION nexus_public_site(text, text) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION nexus_public_site(text, text) TO nexus_app")


def downgrade() -> None:
    op.execute("DROP FUNCTION nexus_public_site(text, text)")
