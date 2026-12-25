"""Human empty-bus inspections against a specific scan count."""

from alembic import op

revision = "0183_bus_clearance"
down_revision = "0182a_transport_policies"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE bus_inspections (
          id varchar(128) PRIMARY KEY, tenant_id varchar(128) NOT NULL, trip_id varchar(128) NOT NULL,
          staff_id varchar(128) NOT NULL, scan_count integer NOT NULL CHECK(scan_count>=0),
          at timestamptz NOT NULL, client_id uuid NOT NULL,
          FOREIGN KEY(trip_id,tenant_id) REFERENCES transport_trips(id,tenant_id),
          FOREIGN KEY(staff_id,tenant_id) REFERENCES role_profiles(id,tenant_id),
          UNIQUE(tenant_id,client_id), UNIQUE(tenant_id,trip_id,scan_count))
    """)
    op.execute("ALTER TABLE bus_inspections ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE bus_inspections FORCE ROW LEVEL SECURITY")
    op.execute("""CREATE POLICY tenant_isolation ON bus_inspections USING
        (tenant_id=current_setting('app.tenant_id', true))""")
    op.execute("GRANT SELECT,INSERT ON bus_inspections TO nexus_app")


def downgrade() -> None:
    op.drop_table("bus_inspections")
