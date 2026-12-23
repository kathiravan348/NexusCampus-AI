"""M80 smart campus devices, readings, door events and energy (NEX-702, D246, D277, D302)."""

import re
from collections.abc import Sequence

from alembic import op

revision: str = "0150_smart_campus"
down_revision: str | None = "0149_edge_sync"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = (
    "iot_devices",
    "iot_device_identities",
    "iot_readings",
    "iot_access_events",
    "iot_energy_meters",
    "iot_energy_suggestions",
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
    _sql("""CREATE TABLE iot_devices (
        name TEXT NOT NULL,
        kind VARCHAR(24) NOT NULL,
        provider_key VARCHAR(32) NOT NULL,
        external_id TEXT NOT NULL,
        edge_node_id VARCHAR(128),
        facility_id VARCHAR(128),
        status VARCHAR(16) NOT NULL,
        installed_at TIMESTAMP WITH TIME ZONE,
        retired_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_iot_devices PRIMARY KEY (id),
        CONSTRAINT fk_iot_devices_edge_node_id_tenant_id_edge_nodes FOREIGN KEY(edge_node_id, tenant_id)
            REFERENCES edge_nodes (id, tenant_id),
        CONSTRAINT fk_iot_devices_facility_id_tenant_id_rooms FOREIGN KEY(facility_id, tenant_id) REFERENCES
            rooms (id, tenant_id),
        CONSTRAINT uq_iot_devices_ref_tenant UNIQUE (id, tenant_id),
        CONSTRAINT uq_iot_devices_external UNIQUE (tenant_id, external_id),
        CONSTRAINT ck_iot_devices_name CHECK (<name,200>),
        CONSTRAINT ck_iot_devices_external_id CHECK (<external_id,120>),
        CONSTRAINT ck_iot_devices_provider_key CHECK (provider_key ~ '^[a-z][a-z0-9_-]{1,31}$'),
        CONSTRAINT ck_iot_devices_kind CHECK (kind IN ('access_reader', 'environment_sensor',
            'occupancy_counter', 'energy_meter')),
        CONSTRAINT ck_iot_devices_status CHECK (status IN ('pending', 'active', 'faulty', 'retired')),
        CONSTRAINT ck_iot_devices_reader_server CHECK (kind <> 'access_reader' OR edge_node_id IS NOT NULL),
        CONSTRAINT ck_iot_devices_installed_at CHECK ((installed_at IS NULL) = (status = 'pending')),
        CONSTRAINT ck_iot_devices_retired_at CHECK ((retired_at IS NULL) = (status <> 'retired')),
        CONSTRAINT ck_iot_devices_retired_after_installed CHECK (retired_at >= installed_at),
        CONSTRAINT fk_iot_devices_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_iot_devices_tenant ON iot_devices (tenant_id, created_at)""")
    _sql("""CREATE TABLE iot_device_identities (
        device_id VARCHAR(128) NOT NULL,
        certificate_fingerprint VARCHAR(64) NOT NULL,
        certificate TEXT NOT NULL,
        private_key TEXT,
        issued_at TIMESTAMP WITH TIME ZONE NOT NULL,
        expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
        revoked_at TIMESTAMP WITH TIME ZONE,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_iot_device_identities PRIMARY KEY (id),
        CONSTRAINT fk_iot_device_identities_device_id_tenant_id_iot_devices FOREIGN KEY(device_id, tenant_id)
            REFERENCES iot_devices (id, tenant_id) ON DELETE CASCADE,
        CONSTRAINT uq_iot_device_identities_fingerprint UNIQUE (certificate_fingerprint),
        CONSTRAINT ck_iot_device_identities_fingerprint CHECK (certificate_fingerprint ~ '^[a-f0-9]{64}$'),
        CONSTRAINT ck_iot_device_identities_expires_at CHECK (expires_at > issued_at AND expires_at <= issued_at
            + interval '400 days'),
        CONSTRAINT ck_iot_device_identities_revoked_at CHECK (revoked_at >= issued_at),
        CONSTRAINT ck_iot_device_identities_no_key_after_end CHECK (revoked_at IS NULL OR private_key IS NULL),
        CONSTRAINT ck_iot_device_identities_private_key_sealed CHECK (private_key IS NULL OR
            m87_valid_ciphertext(private_key)),
        CONSTRAINT fk_iot_device_identities_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_iot_device_identities_tenant ON iot_device_identities (tenant_id, device_id)""")
    _sql("""CREATE UNIQUE INDEX uq_iot_device_identities_live ON iot_device_identities (device_id) WHERE revoked_at
            IS NULL""")
    _sql("""CREATE TABLE iot_readings (
        device_id VARCHAR(128) NOT NULL,
        metric VARCHAR(24) NOT NULL,
        value DOUBLE PRECISION NOT NULL,
        recorded_at TIMESTAMP WITH TIME ZONE NOT NULL,
        received_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_iot_readings PRIMARY KEY (id),
        CONSTRAINT fk_iot_readings_device_id_tenant_id_iot_devices FOREIGN KEY(device_id, tenant_id) REFERENCES
            iot_devices (id, tenant_id),
        CONSTRAINT uq_iot_readings_once UNIQUE (device_id, metric, recorded_at),
        CONSTRAINT ck_iot_readings_metric CHECK (metric IN ('temperature_c', 'humidity_percent', 'co2_ppm',
            'occupancy_count', 'energy_kwh', 'water_litres')),
        CONSTRAINT ck_iot_readings_received_at CHECK (received_at >= recorded_at),
        CONSTRAINT ck_iot_readings_value CHECK (abs(value) <= 1e15 AND (metric = 'temperature_c' OR value >=
            0)),
        CONSTRAINT ck_iot_readings_humidity CHECK (metric <> 'humidity_percent' OR value <= 100),
        CONSTRAINT ck_iot_readings_occupancy CHECK (metric <> 'occupancy_count' OR value = floor(value)),
        CONSTRAINT fk_iot_readings_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_iot_readings_tenant ON iot_readings (tenant_id, recorded_at)""")
    _sql("""CREATE TABLE iot_access_events (
        device_id VARCHAR(128) NOT NULL,
        client_id VARCHAR(128) NOT NULL,
        direction VARCHAR(8) NOT NULL,
        subject_kind VARCHAR(16) NOT NULL,
        subject_id VARCHAR(128),
        credential VARCHAR(16) NOT NULL,
        outcome VARCHAR(8) NOT NULL,
        denied_reason VARCHAR(16),
        occurred_at TIMESTAMP WITH TIME ZONE NOT NULL,
        recorded_offline BOOLEAN NOT NULL,
        synced_at TIMESTAMP WITH TIME ZONE,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_iot_access_events PRIMARY KEY (id),
        CONSTRAINT fk_iot_access_events_device_id_tenant_id_iot_devices FOREIGN KEY(device_id, tenant_id)
            REFERENCES iot_devices (id, tenant_id),
        CONSTRAINT uq_iot_access_events_client UNIQUE (tenant_id, client_id),
        CONSTRAINT ck_iot_access_events_client_id CHECK (length(client_id) BETWEEN 1 AND 128),
        CONSTRAINT ck_iot_access_events_direction CHECK (direction IN ('in', 'out')),
        CONSTRAINT ck_iot_access_events_subject_kind CHECK (subject_kind IN ('visitor', 'staff', 'learner',
            'vehicle')),
        CONSTRAINT ck_iot_access_events_credential CHECK (credential IN ('card', 'qr', 'pin',
            'biometric_match')),
        CONSTRAINT ck_iot_access_events_outcome CHECK (outcome IN ('granted', 'denied')),
        CONSTRAINT ck_iot_access_events_granted_subject CHECK (outcome = 'denied' OR subject_kind = 'visitor' OR
            subject_id IS NOT NULL),
        CONSTRAINT ck_iot_access_events_denied_reason CHECK (denied_reason IN ('card_blocked', 'out_of_hours',
            'not_permitted', 'unknown_card')),
        CONSTRAINT ck_iot_access_events_denied CHECK ((denied_reason IS NOT NULL) = (outcome = 'denied')),
        CONSTRAINT ck_iot_access_events_online_synced CHECK (recorded_offline OR synced_at IS NOT NULL),
        CONSTRAINT ck_iot_access_events_synced_at CHECK (synced_at >= occurred_at),
        CONSTRAINT fk_iot_access_events_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_iot_access_events_device ON iot_access_events (tenant_id, device_id, occurred_at)""")
    _sql("""CREATE INDEX ix_iot_access_events_tenant ON iot_access_events (tenant_id, occurred_at)""")
    _sql("""CREATE TABLE iot_energy_meters (
        device_id VARCHAR(128) NOT NULL,
        utility VARCHAR(16) NOT NULL,
        unit VARCHAR(8) NOT NULL,
        facility_id VARCHAR(128),
        last_reading_at TIMESTAMP WITH TIME ZONE,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_iot_energy_meters PRIMARY KEY (id),
        CONSTRAINT fk_iot_energy_meters_device_id_tenant_id_iot_devices FOREIGN KEY(device_id, tenant_id)
            REFERENCES iot_devices (id, tenant_id) ON DELETE CASCADE,
        CONSTRAINT fk_iot_energy_meters_facility_id_tenant_id_rooms FOREIGN KEY(facility_id, tenant_id)
            REFERENCES rooms (id, tenant_id),
        CONSTRAINT uq_iot_energy_meters_device UNIQUE (device_id),
        CONSTRAINT ck_iot_energy_meters_unit CHECK ((utility = 'electricity' AND unit = 'kwh') OR (utility =
            'water' AND unit = 'litres') OR (utility = 'gas' AND unit = 'm3') OR (utility = 'solar' AND unit =
            'kwh')),
        CONSTRAINT fk_iot_energy_meters_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_iot_energy_meters_tenant ON iot_energy_meters (tenant_id)""")
    _sql("""CREATE TABLE iot_energy_suggestions (
        meter_ids VARCHAR(128)[] NOT NULL,
        action VARCHAR(24) NOT NULL,
        summary TEXT NOT NULL,
        estimated_saving_kwh DOUBLE PRECISION,
        reasons TEXT[] NOT NULL,
        decision VARCHAR(16) NOT NULL,
        decided_by_staff_profile_id VARCHAR(128),
        decided_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_iot_energy_suggestions PRIMARY KEY (id),
        CONSTRAINT fk_iot_energy_suggestions_decided_by_staff_profile_id_t_c940 FOREIGN
            KEY(decided_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT ck_iot_energy_suggestions_meter_ids CHECK (cardinality(meter_ids) BETWEEN 1 AND 10),
        CONSTRAINT ck_iot_energy_suggestions_reasons CHECK (cardinality(reasons) BETWEEN 1 AND 5),
        CONSTRAINT ck_iot_energy_suggestions_action CHECK (action IN ('schedule_change', 'setpoint_change',
            'maintenance_check')),
        CONSTRAINT ck_iot_energy_suggestions_summary CHECK (<summary,300>),
        CONSTRAINT ck_iot_energy_suggestions_saving CHECK (estimated_saving_kwh BETWEEN 0 AND 1e15),
        CONSTRAINT ck_iot_energy_suggestions_decision CHECK (decision IN ('pending', 'accepted', 'dismissed')),
        CONSTRAINT ck_iot_energy_suggestions_decider CHECK ((decided_by_staff_profile_id IS NULL) = (decision =
            'pending')),
        CONSTRAINT ck_iot_energy_suggestions_decided_at CHECK ((decided_at IS NULL) = (decision = 'pending')),
        CONSTRAINT ck_iot_energy_suggestions_decided_after CHECK (decided_at >= created_at),
        CONSTRAINT fk_iot_energy_suggestions_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_iot_energy_suggestions_tenant ON iot_energy_suggestions (tenant_id, created_at)""")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute("GRANT INSERT, DELETE, UPDATE (name, status, installed_at, retired_at) ON iot_devices TO nexus_app")
    op.execute("GRANT INSERT, UPDATE (revoked_at, private_key) ON iot_device_identities TO nexus_app")
    op.execute("GRANT INSERT ON iot_readings, iot_access_events TO nexus_app")
    op.execute("GRANT INSERT, UPDATE (last_reading_at) ON iot_energy_meters TO nexus_app")
    op.execute(
        "GRANT INSERT, UPDATE (decision, decided_by_staff_profile_id, decided_at) "
        "ON iot_energy_suggestions TO nexus_app"
    )
    op.execute("""
        CREATE FUNCTION m80_append_only() RETURNS trigger
        LANGUAGE plpgsql SET search_path TO pg_catalog AS $$
        BEGIN
            RAISE EXCEPTION 'iot_access_events is append-only (% refused)', TG_OP
                USING ERRCODE = 'insufficient_privilege';
        END $$""")
    op.execute(
        "CREATE TRIGGER iot_access_events_append_only BEFORE UPDATE OR DELETE ON iot_access_events "
        "FOR EACH ROW EXECUTE FUNCTION m80_append_only()"
    )
    op.execute(
        "CREATE TRIGGER iot_access_events_no_truncate BEFORE TRUNCATE ON iot_access_events "
        "FOR EACH STATEMENT EXECUTE FUNCTION m80_append_only()"
    )


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m80_append_only()")
