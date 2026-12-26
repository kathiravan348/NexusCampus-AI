"""Dedicated attendance mappings and append-only scan results."""

from alembic import op

revision = "0197_reader_results"
down_revision = "0196_connector_setup"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE iot_device_identities ADD COLUMN rotated boolean NOT NULL DEFAULT false")
    op.execute("GRANT UPDATE(rotated) ON iot_device_identities TO nexus_app")
    op.execute("""CREATE TABLE attendance_reader_links(
        id varchar(128) PRIMARY KEY,tenant_id varchar(128) NOT NULL REFERENCES tenants(id),
        device_id varchar(128) NOT NULL,profile_id varchar(128) NOT NULL,
        machine_code varchar(64) NOT NULL CHECK(machine_code ~ '^[A-Za-z0-9_-]{1,64}$'),
        starts_on date NOT NULL, ends_on date NOT NULL CHECK(ends_on>=starts_on),
        created_at timestamptz NOT NULL,
        FOREIGN KEY(device_id,tenant_id) REFERENCES iot_devices(id,tenant_id),
        FOREIGN KEY(profile_id,tenant_id) REFERENCES role_profiles(id,tenant_id),
        CONSTRAINT uq_reader_link UNIQUE(id,tenant_id),
        CONSTRAINT uq_reader_code UNIQUE(tenant_id,device_id,machine_code,starts_on))""")
    op.execute("""CREATE TABLE attendance_reader_scans(
        id varchar(128) PRIMARY KEY, tenant_id varchar(128) NOT NULL REFERENCES tenants(id),
        device_id varchar(128) NOT NULL,link_id varchar(128) NOT NULL,
        reference varchar(64) NOT NULL, direction varchar(3) NOT NULL CHECK(direction IN ('in','out')),
        scanned_at timestamptz NOT NULL, received_at timestamptz NOT NULL,
        FOREIGN KEY(device_id,tenant_id) REFERENCES iot_devices(id,tenant_id),
        FOREIGN KEY(link_id,tenant_id) REFERENCES attendance_reader_links(id,tenant_id),
        CONSTRAINT uq_reader_scan UNIQUE(tenant_id,device_id,reference))""")
    op.execute("""CREATE TABLE door_retention_rules(
        id varchar(128) PRIMARY KEY,tenant_id varchar(128) NOT NULL REFERENCES tenants(id),
        event_id varchar(128),days integer NOT NULL CHECK(days BETWEEN 1 AND 36500),
        created_at timestamptz NOT NULL)""")
    op.execute("CREATE INDEX ix_door_rule ON door_retention_rules(tenant_id,event_id,created_at)")
    op.execute("ALTER TABLE iot_access_events ADD COLUMN expires_at timestamptz")
    for table in ("attendance_reader_links", "attendance_reader_scans", "door_retention_rules"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(f"""CREATE POLICY tenant_isolation ON {table}
            USING (tenant_id=current_setting('app.tenant_id',true))""")
        op.execute(f"GRANT SELECT,INSERT ON {table} TO nexus_app")
        op.execute(f"""CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table}
            FOR EACH ROW EXECUTE FUNCTION m80_append_only()""")
        op.execute(f"""CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table}
            FOR EACH STATEMENT EXECUTE FUNCTION m80_append_only()""")


def downgrade() -> None:
    op.drop_column("iot_device_identities", "rotated")
    op.drop_column("iot_access_events", "expires_at")
    op.drop_table("door_retention_rules")
    op.drop_table("attendance_reader_scans")
    op.drop_table("attendance_reader_links")
