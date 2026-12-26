"""Separate tracker and signed GPS feeds. Snapshot visibility on every point."""

from alembic import op

revision = "0199_position_sources"
down_revision = "0198_reader_duties"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table in ("vehicle_trackers", "vehicle_positions"):
        op.execute(f"ALTER TABLE {table} ADD COLUMN source varchar(10) NOT NULL DEFAULT 'tracker'")
    op.execute("ALTER TABLE vehicle_positions ADD COLUMN expires_at timestamptz")
    op.execute("DROP INDEX uq_vehicle_trackers_live")
    op.execute("""CREATE UNIQUE INDEX uq_vehicle_trackers_live ON vehicle_trackers(vehicle_id,source)
        WHERE revoked_at IS NULL""")
    op.execute("GRANT INSERT,UPDATE(revoked_at) ON vehicle_trackers TO nexus_app")
    op.execute("""CREATE TABLE vehicle_source_rules(
        id varchar(128) PRIMARY KEY, tenant_id varchar(128) NOT NULL REFERENCES tenants(id),
        vehicle_id varchar(128) NOT NULL,trip_id varchar(128),event_at timestamptz,
        main varchar(10) NOT NULL CHECK(main IN ('tracker','gps','driver','staff')),
        backup varchar(10) CHECK(backup IN ('tracker','gps','driver','staff') AND backup<>main),
        days integer CHECK(days BETWEEN 1 AND 36500), silence integer NOT NULL CHECK(silence BETWEEN 30 AND 3600),
        created_at timestamptz NOT NULL, CHECK((trip_id IS NULL)=(event_at IS NULL)),
        FOREIGN KEY(vehicle_id,tenant_id) REFERENCES vehicles(id,tenant_id),
        FOREIGN KEY(tenant_id,trip_id,vehicle_id,event_at)
            REFERENCES vehicle_positions(tenant_id,trip_id,vehicle_id,at))""")
    op.execute("""CREATE INDEX ix_vehicle_source_rules ON vehicle_source_rules
        (tenant_id,vehicle_id,trip_id,event_at,created_at)""")
    op.execute("ALTER TABLE vehicle_source_rules ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE vehicle_source_rules FORCE ROW LEVEL SECURITY")
    op.execute("""CREATE POLICY tenant_isolation ON vehicle_source_rules
        USING(tenant_id=current_setting('app.tenant_id',true))""")
    op.execute("GRANT SELECT,INSERT ON vehicle_source_rules TO nexus_app")
    op.execute("""CREATE TRIGGER vehicle_source_rules_append_only BEFORE UPDATE OR DELETE ON vehicle_source_rules
        FOR EACH ROW EXECUTE FUNCTION m80_append_only()""")
    op.execute("""CREATE TRIGGER vehicle_source_rules_no_truncate BEFORE TRUNCATE ON vehicle_source_rules
        FOR EACH STATEMENT EXECUTE FUNCTION m80_append_only()""")


def downgrade() -> None:
    op.drop_table("vehicle_source_rules")
    op.execute("REVOKE INSERT,UPDATE(revoked_at) ON vehicle_trackers FROM nexus_app")
    op.execute("UPDATE vehicle_trackers SET revoked_at=now() WHERE source='gps' AND revoked_at IS NULL")
    op.execute("DROP INDEX uq_vehicle_trackers_live")
    op.execute("CREATE UNIQUE INDEX uq_vehicle_trackers_live ON vehicle_trackers(vehicle_id) WHERE revoked_at IS NULL")
    op.drop_column("vehicle_positions", "expires_at")
    for table in ("vehicle_trackers", "vehicle_positions"):
        op.drop_column(table, "source")
