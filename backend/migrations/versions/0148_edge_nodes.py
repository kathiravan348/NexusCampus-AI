"""M79 campus servers: joining, health and sync conflicts (NEX-700, D245, D276, D300)."""

import re
from collections.abc import Sequence

from alembic import op

revision: str = "0148_edge_nodes"
down_revision: str | None = "0147_app_links"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = (
    "edge_nodes",
    "edge_enrolments",
    "edge_health",
    "edge_sync_conflicts",
)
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
    _sql(r"""CREATE TABLE edge_nodes (
        name TEXT NOT NULL,
        site_label TEXT NOT NULL,
        status VARCHAR(16) NOT NULL,
        software_version VARCHAR(64) NOT NULL,
        served_modules JSONB DEFAULT '[]'::jsonb NOT NULL,
        last_seen_at TIMESTAMP WITH TIME ZONE,
        enrolled_at TIMESTAMP WITH TIME ZONE,
        retired_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_edge_nodes PRIMARY KEY (id),
        CONSTRAINT uq_edge_nodes_ref_tenant UNIQUE (id, tenant_id),
        CONSTRAINT ck_edge_nodes_name CHECK (<name,200>),
        CONSTRAINT ck_edge_nodes_site_label CHECK (<site_label,200>),
        CONSTRAINT ck_edge_nodes_status CHECK (status IN ('enrolling', 'active', 'degraded', 'offline',
            'retired')),
        CONSTRAINT ck_edge_nodes_software_version CHECK (software_version ~
            '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$'),
        CONSTRAINT ck_edge_nodes_served_modules CHECK (jsonb_typeof(served_modules) = 'array' AND
            jsonb_array_length(served_modules) <= 40),
        CONSTRAINT ck_edge_nodes_enrolled_at CHECK ((enrolled_at IS NULL) = (status = 'enrolling')),
        CONSTRAINT ck_edge_nodes_retired_at CHECK ((retired_at IS NULL) = (status <> 'retired')),
        CONSTRAINT ck_edge_nodes_retired_after_enrolled CHECK (retired_at >= enrolled_at),
        CONSTRAINT fk_edge_nodes_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_edge_nodes_tenant ON edge_nodes (tenant_id, created_at)""")
    _sql("""CREATE TABLE edge_enrolments (
        node_id VARCHAR(128) NOT NULL,
        requested_by_staff_profile_id VARCHAR(128) NOT NULL,
        status VARCHAR(16) NOT NULL,
        code_hint VARCHAR(4) NOT NULL,
        code_hash VARCHAR(64) NOT NULL,
        token_hash VARCHAR(64),
        claimed_at TIMESTAMP WITH TIME ZONE,
        expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
        approved_by_staff_profile_id VARCHAR(128),
        decided_at TIMESTAMP WITH TIME ZONE,
        rejection_reason TEXT,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_edge_enrolments PRIMARY KEY (id),
        CONSTRAINT fk_edge_enrolments_node_id_tenant_id_edge_nodes FOREIGN KEY(node_id, tenant_id) REFERENCES
            edge_nodes (id, tenant_id) ON DELETE CASCADE,
        CONSTRAINT fk_edge_enrolments_requested_by_staff_profile_id_tenant_828b FOREIGN
            KEY(requested_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT fk_edge_enrolments_approved_by_staff_profile_id_tenant__c1d8 FOREIGN
            KEY(approved_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT uq_edge_enrolments_code UNIQUE (code_hash),
        CONSTRAINT uq_edge_enrolments_token UNIQUE (token_hash),
        CONSTRAINT ck_edge_enrolments_status CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
        CONSTRAINT ck_edge_enrolments_code CHECK (code_hint ~ '^[A-Z0-9]{4}$' AND code_hash ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ck_edge_enrolments_token CHECK (token_hash ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ck_edge_enrolments_claimed_at CHECK ((token_hash IS NULL) = (claimed_at IS NULL)),
        CONSTRAINT ck_edge_enrolments_expires_at CHECK (expires_at > created_at AND expires_at <= created_at +
            interval '1 day'),
        CONSTRAINT ck_edge_enrolments_decision CHECK ((approved_by_staff_profile_id IS NOT NULL) = (status IN
            ('approved', 'rejected')) AND (decided_at IS NOT NULL) = (status IN ('approved', 'rejected'))),
        CONSTRAINT ck_edge_enrolments_rejection_when CHECK ((rejection_reason IS NOT NULL) = (status =
            'rejected')),
        CONSTRAINT ck_edge_enrolments_rejection_reason CHECK (<rejection_reason,300>),
        CONSTRAINT ck_edge_enrolments_two_people CHECK (approved_by_staff_profile_id <>
            requested_by_staff_profile_id),
        CONSTRAINT fk_edge_enrolments_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_edge_enrolments_node ON edge_enrolments (node_id, created_at)""")
    _sql("""CREATE UNIQUE INDEX uq_edge_enrolments_pending ON edge_enrolments (node_id) WHERE status = 'pending'""")
    _sql("""CREATE TABLE edge_health (
        node_id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        reported_at TIMESTAMP WITH TIME ZONE NOT NULL,
        cpu_percent NUMERIC(5, 2) NOT NULL,
        disk_free_percent NUMERIC(5, 2) NOT NULL,
        outbox_pending INTEGER NOT NULL,
        oldest_pending_at TIMESTAMP WITH TIME ZONE,
        last_sync_at TIMESTAMP WITH TIME ZONE,
        sync_state VARCHAR(16) NOT NULL,
        issue_keys VARCHAR(200)[] DEFAULT '{}' NOT NULL,
        CONSTRAINT pk_edge_health PRIMARY KEY (node_id),
        CONSTRAINT fk_edge_health_node_id_tenant_id_edge_nodes FOREIGN KEY(node_id, tenant_id) REFERENCES
            edge_nodes (id, tenant_id),
        CONSTRAINT ck_edge_health_percent CHECK (cpu_percent BETWEEN 0 AND 100 AND disk_free_percent BETWEEN 0
            AND 100),
        CONSTRAINT ck_edge_health_outbox_pending CHECK (outbox_pending >= 0),
        CONSTRAINT ck_edge_health_oldest_pending_at CHECK ((oldest_pending_at IS NOT NULL) = (outbox_pending >
            0)),
        CONSTRAINT ck_edge_health_sync_state CHECK (sync_state IN ('in_sync', 'behind', 'paused', 'failing')),
        CONSTRAINT ck_edge_health_issue_keys CHECK (cardinality(issue_keys) <= 10),
        CONSTRAINT fk_edge_health_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_edge_health_tenant ON edge_health (tenant_id)""")
    _sql(r"""CREATE TABLE edge_sync_conflicts (
        node_id VARCHAR(128) NOT NULL,
        device_id VARCHAR(128) NOT NULL,
        module_id VARCHAR(3) NOT NULL,
        operation VARCHAR(120) NOT NULL,
        merge_rule VARCHAR(32) NOT NULL,
        summary_key VARCHAR(200) NOT NULL,
        client_version INTEGER NOT NULL,
        server_version INTEGER NOT NULL,
        safety_record BOOLEAN NOT NULL,
        status VARCHAR(16) NOT NULL,
        resolution VARCHAR(16),
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        resolved_at TIMESTAMP WITH TIME ZONE,
        captured_at TIMESTAMP WITH TIME ZONE,
        held_write TEXT,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_edge_sync_conflicts PRIMARY KEY (id),
        CONSTRAINT fk_edge_sync_conflicts_node_id_tenant_id_edge_nodes FOREIGN KEY(node_id, tenant_id)
            REFERENCES edge_nodes (id, tenant_id),
        CONSTRAINT ck_edge_sync_conflicts_module_id CHECK (module_id ~ '^[MP](0[1-9]|[1-9][0-9])$'),
        CONSTRAINT ck_edge_sync_conflicts_operation CHECK (operation ~
            '^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)*$'),
        CONSTRAINT ck_edge_sync_conflicts_merge_rule CHECK (merge_rule IN ('lww-audited', 'append-only',
            'manual-review-only')),
        CONSTRAINT ck_edge_sync_conflicts_versions CHECK (client_version >= 0 AND server_version >= 0),
        CONSTRAINT ck_edge_sync_conflicts_status CHECK (status IN ('open', 'resolved')),
        CONSTRAINT ck_edge_sync_conflicts_resolution CHECK (resolution IN ('keep_server', 'keep_client',
            'merged')),
        CONSTRAINT ck_edge_sync_conflicts_resolved CHECK ((resolution IS NOT NULL) = (status = 'resolved') AND
            (resolved_at IS NOT NULL) = (status = 'resolved')),
        CONSTRAINT ck_edge_sync_conflicts_resolved_after_created CHECK (resolved_at >= created_at),
        CONSTRAINT ck_edge_sync_conflicts_protected CHECK (resolution IS DISTINCT FROM 'keep_client' OR (NOT
            safety_record AND merge_rule <> 'append-only')),
        CONSTRAINT fk_edge_sync_conflicts_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_edge_sync_conflicts_node ON edge_sync_conflicts (node_id, created_at)""")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute("GRANT INSERT, UPDATE (name, site_label, status, retired_at, enrolled_at) ON edge_nodes TO nexus_app")
    op.execute("GRANT DELETE ON edge_nodes TO nexus_app")
    op.execute(
        "GRANT INSERT, UPDATE (status, approved_by_staff_profile_id, decided_at, rejection_reason) "
        "ON edge_enrolments TO nexus_app"
    )
    op.execute("GRANT UPDATE (status, resolution, resolved_at) ON edge_sync_conflicts TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)

