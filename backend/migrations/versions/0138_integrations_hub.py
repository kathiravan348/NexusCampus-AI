"""M75 integrations hub: API clients, webhooks and deliveries, services, sync jobs, matches (NEX-690, D290)."""

import re
from collections.abc import Sequence

from alembic import op

revision: str = "0138_integrations_hub"
down_revision: str | None = "0137_trust_centre"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = (
    "api_clients",
    "webhook_subscriptions",
    "webhook_deliveries",
    "integration_connections",
    "integration_sync_jobs",
    "integration_field_mappings",
    "integration_mapping_suggestions",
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
    _sql("""CREATE TABLE api_clients (
        name TEXT NOT NULL,
        client_id VARCHAR(48) NOT NULL,
        scopes TEXT[] NOT NULL,
        grants JSONB NOT NULL,
        status VARCHAR(16) NOT NULL,
        rate_limit_per_minute INTEGER NOT NULL,
        secret_hash VARCHAR(64) NOT NULL,
        secret_last4 VARCHAR(4) NOT NULL,
        secret_rotated_at TIMESTAMP WITH TIME ZONE NOT NULL,
        created_by_staff_profile_id VARCHAR(128) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        revoked_at TIMESTAMP WITH TIME ZONE,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_api_clients PRIMARY KEY (id),
        CONSTRAINT fk_api_clients_created_by_staff_profile_id_tenant_id_ro_d46c FOREIGN
            KEY(created_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT uq_api_clients_ref_tenant UNIQUE (id, tenant_id),
        CONSTRAINT uq_api_clients_client_id UNIQUE (client_id),
        CONSTRAINT ck_api_clients_name CHECK (<name,200>),
        CONSTRAINT ck_api_clients_client_id CHECK (client_id ~ '^nxc_[a-z0-9]{16,40}$'),
        CONSTRAINT ck_api_clients_scopes CHECK (cardinality(scopes) BETWEEN 1 AND 50),
        CONSTRAINT ck_api_clients_grants CHECK (jsonb_typeof(grants) = 'array'),
        CONSTRAINT ck_api_clients_status CHECK (status IN ('active', 'suspended', 'revoked')),
        CONSTRAINT ck_api_clients_rate_limit CHECK (rate_limit_per_minute BETWEEN 10 AND 6000),
        CONSTRAINT ck_api_clients_secret_hash CHECK (secret_hash ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ck_api_clients_secret_last4 CHECK (secret_last4 ~ '^[A-Za-z0-9]{4}$'),
        CONSTRAINT ck_api_clients_revoked CHECK ((status = 'revoked') = (revoked_at IS NOT NULL)),
        CONSTRAINT ck_api_clients_revoked_order CHECK (revoked_at >= created_at),
        CONSTRAINT fk_api_clients_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_api_clients_created ON api_clients (tenant_id, created_at)""")
    _sql("""CREATE TABLE webhook_subscriptions (
        url TEXT NOT NULL,
        event_types TEXT[] NOT NULL,
        status VARCHAR(16) NOT NULL,
        signing_secret TEXT NOT NULL,
        signing_secret_last4 VARCHAR(4) NOT NULL,
        signing_algorithm VARCHAR(16) NOT NULL,
        max_attempts INTEGER NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        disabled_reason TEXT,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_webhook_subscriptions PRIMARY KEY (id),
        CONSTRAINT uq_webhook_subscriptions_ref_tenant UNIQUE (id, tenant_id),
        CONSTRAINT ck_webhook_subscriptions_url CHECK (url ~ '^https://' AND length(url) <= 2048),
        CONSTRAINT ck_webhook_subscriptions_event_types CHECK (cardinality(event_types) BETWEEN 1 AND 50),
        CONSTRAINT ck_webhook_subscriptions_status CHECK (status IN ('active', 'paused', 'disabled')),
        CONSTRAINT ck_webhook_subscriptions_signing_secret CHECK (signing_secret ~ '^v1:'),
        CONSTRAINT ck_webhook_subscriptions_signing_secret_last4 CHECK (signing_secret_last4 ~
            '^[A-Za-z0-9]{4}$'),
        CONSTRAINT ck_webhook_subscriptions_signing_algorithm CHECK (signing_algorithm = 'hmac-sha256'),
        CONSTRAINT ck_webhook_subscriptions_max_attempts CHECK (max_attempts BETWEEN 1 AND 10),
        CONSTRAINT ck_webhook_subscriptions_disabled CHECK ((status = 'disabled') = (disabled_reason IS NOT
            NULL)),
        CONSTRAINT ck_webhook_subscriptions_disabled_reason CHECK (<disabled_reason,300>),
        CONSTRAINT fk_webhook_subscriptions_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_webhook_subscriptions_created ON webhook_subscriptions (tenant_id, created_at)""")
    _sql("""CREATE TABLE webhook_deliveries (
        subscription_id VARCHAR(128) NOT NULL,
        event_id VARCHAR(128) NOT NULL,
        event_type VARCHAR(128) NOT NULL,
        attempt INTEGER NOT NULL,
        status VARCHAR(16) NOT NULL,
        response_status INTEGER,
        next_attempt_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        delivered_at TIMESTAMP WITH TIME ZONE,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_webhook_deliveries PRIMARY KEY (id),
        CONSTRAINT fk_webhook_deliveries_subscription_id_tenant_id_webhook_2673 FOREIGN KEY(subscription_id,
            tenant_id) REFERENCES webhook_subscriptions (id, tenant_id),
        CONSTRAINT uq_webhook_deliveries_once UNIQUE (tenant_id, subscription_id, event_id),
        CONSTRAINT ck_webhook_deliveries_event_type CHECK (event_type ~
            '^[mp][0-9]{2}([.][a-z][a-zA-Z0-9]*){2,}$'),
        CONSTRAINT ck_webhook_deliveries_attempt CHECK (attempt >= 1),
        CONSTRAINT ck_webhook_deliveries_status CHECK (status IN ('pending', 'delivered', 'failed',
            'abandoned')),
        CONSTRAINT ck_webhook_deliveries_response_status CHECK (response_status BETWEEN 100 AND 599),
        CONSTRAINT ck_webhook_deliveries_response_when CHECK ((status IN ('delivered', 'failed')) =
            (response_status IS NOT NULL)),
        CONSTRAINT ck_webhook_deliveries_next_attempt CHECK ((status IN ('pending', 'failed')) =
            (next_attempt_at IS NOT NULL)),
        CONSTRAINT ck_webhook_deliveries_delivered CHECK ((status = 'delivered') = (delivered_at IS NOT NULL)),
        CONSTRAINT ck_webhook_deliveries_delivered_order CHECK (delivered_at >= created_at),
        CONSTRAINT fk_webhook_deliveries_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_webhook_deliveries_created ON webhook_deliveries (tenant_id, subscription_id,
            created_at)""")
    _sql("""CREATE INDEX ix_webhook_deliveries_due ON webhook_deliveries (next_attempt_at) WHERE next_attempt_at IS
            NOT NULL""")
    _sql("""CREATE TABLE integration_connections (
        kind VARCHAR(24) NOT NULL,
        provider_key VARCHAR(32) NOT NULL,
        name TEXT NOT NULL,
        external_tenant_id TEXT,
        status VARCHAR(16) NOT NULL,
        last_error_code VARCHAR(64),
        connected_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_integration_connections PRIMARY KEY (id),
        CONSTRAINT uq_integration_connections_ref_tenant UNIQUE (id, tenant_id),
        CONSTRAINT ck_integration_connections_kind CHECK (kind IN ('lti', 'oneroster', 'google_workspace',
            'microsoft_365', 'payment_gateway', 'messaging_gateway', 'government_portal', 'other')),
        CONSTRAINT ck_integration_connections_provider_key CHECK (provider_key ~ '^[a-z][a-z0-9_-]{1,31}$'),
        CONSTRAINT ck_integration_connections_name CHECK (<name,200>),
        CONSTRAINT ck_integration_connections_external_tenant CHECK (<external_tenant_id,200>),
        CONSTRAINT ck_integration_connections_status CHECK (status IN ('draft', 'connected', 'error',
            'disconnected')),
        CONSTRAINT ck_integration_connections_last_error_code CHECK (last_error_code ~
            '^[a-z][a-z0-9_]{2,63}$'),
        CONSTRAINT ck_integration_connections_error CHECK ((status = 'error') = (last_error_code IS NOT NULL)),
        CONSTRAINT ck_integration_connections_connected CHECK ((status IN ('connected', 'error')) =
            (connected_at IS NOT NULL)),
        CONSTRAINT fk_integration_connections_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_integration_connections_created ON integration_connections (tenant_id, created_at)""")
    _sql("""CREATE TABLE integration_sync_jobs (
        connection_id VARCHAR(128) NOT NULL,
        direction VARCHAR(8) NOT NULL,
        entity VARCHAR(16) NOT NULL,
        status VARCHAR(16) NOT NULL,
        started_at TIMESTAMP WITH TIME ZONE,
        finished_at TIMESTAMP WITH TIME ZONE,
        counts JSONB NOT NULL,
        error_code VARCHAR(64),
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_integration_sync_jobs PRIMARY KEY (id),
        CONSTRAINT fk_integration_sync_jobs_connection_id_tenant_id_integr_b731 FOREIGN KEY(connection_id,
            tenant_id) REFERENCES integration_connections (id, tenant_id),
        CONSTRAINT ck_integration_sync_jobs_direction CHECK (direction IN ('import', 'export')),
        CONSTRAINT ck_integration_sync_jobs_entity CHECK (entity IN ('person', 'class', 'enrolment', 'grade',
            'calendar', 'payment', 'message')),
        CONSTRAINT ck_integration_sync_jobs_status CHECK (status IN ('queued', 'running', 'succeeded', 'failed',
            'cancelled')),
        CONSTRAINT ck_integration_sync_jobs_started CHECK ((status = 'queued') = (started_at IS NULL)),
        CONSTRAINT ck_integration_sync_jobs_finished CHECK ((status IN ('succeeded', 'failed', 'cancelled')) =
            (finished_at IS NOT NULL)),
        CONSTRAINT ck_integration_sync_jobs_finished_order CHECK (finished_at >= started_at),
        CONSTRAINT ck_integration_sync_jobs_counts CHECK (jsonb_typeof(counts) = 'object'),
        CONSTRAINT ck_integration_sync_jobs_error_code CHECK (error_code ~ '^[a-z][a-z0-9_]{2,63}$'),
        CONSTRAINT ck_integration_sync_jobs_failed CHECK ((status = 'failed') = (error_code IS NOT NULL)),
        CONSTRAINT fk_integration_sync_jobs_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_integration_sync_jobs_created ON integration_sync_jobs (tenant_id, connection_id,
            created_at)""")
    _sql("""CREATE TABLE integration_field_mappings (
        connection_id VARCHAR(128) NOT NULL,
        standard VARCHAR(16) NOT NULL,
        entity VARCHAR(16) NOT NULL,
        external_field TEXT NOT NULL,
        nexus_field TEXT NOT NULL,
        transform VARCHAR(16) NOT NULL,
        required BOOLEAN NOT NULL,
        position INTEGER NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_integration_field_mappings PRIMARY KEY (id),
        CONSTRAINT fk_integration_field_mappings_connection_id_tenant_id_i_0276 FOREIGN KEY(connection_id,
            tenant_id) REFERENCES integration_connections (id, tenant_id),
        CONSTRAINT uq_integration_field_mappings_external UNIQUE (tenant_id, connection_id, entity,
            external_field),
        CONSTRAINT uq_integration_field_mappings_nexus UNIQUE (tenant_id, connection_id, entity, nexus_field),
        CONSTRAINT ck_integration_field_mappings_standard CHECK (standard IN ('lti_1_3', 'oneroster_1_2')),
        CONSTRAINT ck_integration_field_mappings_entity CHECK (entity IN ('person', 'class', 'enrolment',
            'grade', 'calendar', 'payment', 'message')),
        CONSTRAINT ck_integration_field_mappings_external_field CHECK (<external_field,200>),
        CONSTRAINT ck_integration_field_mappings_nexus_field CHECK (nexus_field ~
            '^[a-z][a-zA-Z0-9]*([.][a-z][a-zA-Z0-9]*){0,3}$'),
        CONSTRAINT ck_integration_field_mappings_transform CHECK (transform IN ('none', 'lowercase', 'trim',
            'date', 'split_name')),
        CONSTRAINT ck_integration_field_mappings_position CHECK (position BETWEEN 0 AND 199),
        CONSTRAINT fk_integration_field_mappings_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants
            (id)
    )""")
    _sql("""CREATE TABLE integration_mapping_suggestions (
        connection_id VARCHAR(128) NOT NULL,
        entity VARCHAR(16) NOT NULL,
        external_field TEXT NOT NULL,
        nexus_field TEXT NOT NULL,
        transform VARCHAR(16) NOT NULL,
        confidence DOUBLE PRECISION NOT NULL,
        reasons TEXT[] NOT NULL,
        decision VARCHAR(16) NOT NULL,
        decided_by_staff_profile_id VARCHAR(128),
        decided_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_integration_mapping_suggestions PRIMARY KEY (id),
        CONSTRAINT fk_integration_mapping_suggestions_connection_id_tenant_f347 FOREIGN KEY(connection_id,
            tenant_id) REFERENCES integration_connections (id, tenant_id),
        CONSTRAINT fk_integration_mapping_suggestions_decided_by_staff_pro_120b FOREIGN
            KEY(decided_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT ck_integration_mapping_suggestions_entity CHECK (entity IN ('person', 'class', 'enrolment',
            'grade', 'calendar', 'payment', 'message')),
        CONSTRAINT ck_integration_mapping_suggestions_external_field CHECK (<external_field,200>),
        CONSTRAINT ck_integration_mapping_suggestions_nexus_field CHECK (nexus_field ~
            '^[a-z][a-zA-Z0-9]*([.][a-z][a-zA-Z0-9]*){0,3}$'),
        CONSTRAINT ck_integration_mapping_suggestions_transform CHECK (transform IN ('none', 'lowercase',
            'trim', 'date', 'split_name')),
        CONSTRAINT ck_integration_mapping_suggestions_confidence CHECK (confidence BETWEEN 0 AND 1),
        CONSTRAINT ck_integration_mapping_suggestions_reasons CHECK (cardinality(reasons) BETWEEN 1 AND 5),
        CONSTRAINT ck_integration_mapping_suggestions_decision CHECK (decision IN ('pending', 'accepted',
            'dismissed')),
        CONSTRAINT ck_integration_mapping_suggestions_decided CHECK ((decision = 'pending') = (decided_at IS
            NULL) AND (decided_at IS NULL) = (decided_by_staff_profile_id IS NULL)),
        CONSTRAINT ck_integration_mapping_suggestions_decided_order CHECK (decided_at >= created_at),
        CONSTRAINT fk_integration_mapping_suggestions_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES
            tenants (id)
    )""")
    _sql("""CREATE INDEX ix_integration_mapping_suggestions_created ON integration_mapping_suggestions (tenant_id,
            connection_id, created_at)""")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute(
        "GRANT INSERT, DELETE ON webhook_subscriptions, webhook_deliveries, integration_connections, "
        "integration_sync_jobs, integration_field_mappings, integration_mapping_suggestions TO nexus_app"
    )
    op.execute("GRANT INSERT ON api_clients TO nexus_app")
    op.execute(
        "GRANT UPDATE (status, secret_hash, secret_last4, secret_rotated_at, revoked_at) ON api_clients TO nexus_app"
    )
    op.execute(
        "GRANT UPDATE (status, signing_secret, signing_secret_last4, disabled_reason) "
        "ON webhook_subscriptions TO nexus_app"
    )
    op.execute(
        "GRANT UPDATE (attempt, status, response_status, next_attempt_at, delivered_at) "
        "ON webhook_deliveries TO nexus_app"
    )
    op.execute(
        "GRANT UPDATE (provider_key, external_tenant_id, status, last_error_code, connected_at) "
        "ON integration_connections TO nexus_app"
    )
    op.execute(
        "GRANT UPDATE (status, started_at, finished_at, counts, error_code) ON integration_sync_jobs TO nexus_app"
    )
    op.execute(
        "GRANT UPDATE (decision, decided_by_staff_profile_id, decided_at) "
        "ON integration_mapping_suggestions TO nexus_app"
    )


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
