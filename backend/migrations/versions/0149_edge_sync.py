"""M79 how changes travel from a campus server (NEX-701, D301)."""

import re
from collections.abc import Sequence

from alembic import op

revision: str = "0149_edge_sync"
down_revision: str | None = "0148_edge_nodes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("edge_passes",)
_SPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\3000\FEFF'"
)


def _label(match: re.Match[str]) -> str:
    """`<column,limit>`: a trimmed text of 1 to `limit` UTF-16 units, as in the contracts."""
    column, limit = match.groups()
    length = rf"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_SPACE})"


def _sql(statement: str) -> None:
    op.execute(re.sub(r"<(\w+),(\d+)>", _label, statement))


def upgrade() -> None:
    _sql("""CREATE TABLE edge_passes (
        node_id VARCHAR(128) NOT NULL,
        user_id VARCHAR(128) NOT NULL,
        origin_session_id VARCHAR(128) NOT NULL,
        session_id VARCHAR(128) NOT NULL,
        pass_hash VARCHAR(64) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_edge_passes PRIMARY KEY (id),
        CONSTRAINT fk_edge_passes_node_id_tenant_id_edge_nodes FOREIGN KEY(node_id, tenant_id) REFERENCES
            edge_nodes (id, tenant_id),
        CONSTRAINT fk_edge_passes_user_id_users FOREIGN KEY(user_id) REFERENCES users (id),
        CONSTRAINT fk_edge_passes_origin_session_id_sessions FOREIGN KEY(origin_session_id) REFERENCES sessions
            (id),
        CONSTRAINT fk_edge_passes_session_id_sessions FOREIGN KEY(session_id) REFERENCES sessions (id),
        CONSTRAINT uq_edge_passes_pass UNIQUE (pass_hash),
        CONSTRAINT uq_edge_passes_origin UNIQUE (node_id, origin_session_id),
        CONSTRAINT ck_edge_passes_pass_hash CHECK (pass_hash ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ck_edge_passes_expires_at CHECK (expires_at > created_at AND expires_at <= created_at +
            interval '7 days'),
        CONSTRAINT fk_edge_passes_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_edge_passes_tenant ON edge_passes (tenant_id)""")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute("GRANT INSERT, UPDATE (pass_hash) ON edge_passes TO nexus_app")
    op.execute("GRANT INSERT ON edge_sync_conflicts TO nexus_app")
    op.execute("GRANT INSERT, UPDATE ON edge_health TO nexus_app")
    op.execute("GRANT UPDATE (software_version, served_modules, last_seen_at) ON edge_nodes TO nexus_app")
    # A server has no session, so nobody knows its tenant yet: these two look it up by a hash only it can know.
    op.execute("""
        CREATE FUNCTION nexus_edge_claim(code varchar, secret varchar, at timestamptz) RETURNS varchar
        LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
            UPDATE public.edge_enrolments SET token_hash = secret, claimed_at = at
            WHERE code_hash = code AND token_hash IS NULL AND status IN ('pending', 'approved') AND expires_at > at
            RETURNING node_id
        $$""")
    op.execute("""
        CREATE FUNCTION nexus_edge_who(secret varchar)
        RETURNS TABLE (tenant_id varchar, node_id varchar, enrolment varchar, node varchar)
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
            SELECT e.tenant_id, e.node_id, e.status, n.status
            FROM public.edge_enrolments e JOIN public.edge_nodes n ON n.id = e.node_id
            WHERE e.token_hash = secret
        $$""")
    for name in ("nexus_edge_claim(varchar, varchar, timestamptz)", "nexus_edge_who(varchar)"):
        op.execute(f"REVOKE ALL ON FUNCTION {name} FROM PUBLIC")
        op.execute(f"GRANT EXECUTE ON FUNCTION {name} TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION nexus_edge_who(varchar)")
    op.execute("DROP FUNCTION nexus_edge_claim(varchar, varchar, timestamptz)")
    op.execute("REVOKE UPDATE (software_version, served_modules, last_seen_at) ON edge_nodes FROM nexus_app")
    op.execute("REVOKE INSERT, UPDATE ON edge_health FROM nexus_app")
    op.execute("REVOKE INSERT ON edge_sync_conflicts FROM nexus_app")
