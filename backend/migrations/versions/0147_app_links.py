"""M77 the apps that belong to this address (NEX-699, D299).

A phone asks without signing in, so there is no tenant. The function gives only what every installed app shows anyway:
its app id and the fingerprints of its certificates.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0147_app_links"
down_revision: str | None = "0146_mobile_apps"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("""
        CREATE FUNCTION nexus_app_links()
        RETURNS TABLE (bundle_id varchar, fingerprint varchar)
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
            SELECT p.bundle_id, k.fingerprint_sha256
            FROM public.mobile_app_profiles p JOIN public.mobile_app_signing_keys k ON k.profile_id = p.id
            WHERE p.status = 'active' AND k.platform = 'android' AND k.status <> 'revoked'
            UNION
            SELECT p.bundle_id, p.store_fingerprint_sha256 FROM public.mobile_app_profiles p
            WHERE p.status = 'active' AND 'android' = ANY (p.platforms) AND p.store_fingerprint_sha256 IS NOT NULL
            ORDER BY 1, 2
        $$""")
    op.execute("REVOKE ALL ON FUNCTION nexus_app_links() FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION nexus_app_links() TO nexus_app")


def downgrade() -> None:
    op.execute("DROP FUNCTION nexus_app_links()")
