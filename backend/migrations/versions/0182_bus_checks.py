"""Crew checklist and dispatch inbox."""

from alembic import op

revision = "0182_bus_checks"
down_revision = "0181_bus_leaders"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE transport_trips ADD COLUMN dispatch_phone varchar(16)")
    op.execute("GRANT UPDATE(dispatch_phone) ON transport_trips TO nexus_app")
    op.execute("""
      CREATE TABLE bus_crew_reports (
        id varchar(128) PRIMARY KEY,tenant_id varchar(128) NOT NULL,trip_id varchar(128) NOT NULL,
        staff_id varchar(128) NOT NULL,vehicle_id varchar(128) NOT NULL,client_id uuid NOT NULL,
        kind text NOT NULL CHECK(kind IN ('ready','defect','sos')), checks integer NOT NULL,
        at timestamptz NOT NULL, acknowledged_by varchar(128), acknowledged_at timestamptz,
        FOREIGN KEY(trip_id,tenant_id) REFERENCES transport_trips(id,tenant_id),
        FOREIGN KEY(vehicle_id,tenant_id) REFERENCES vehicles(id,tenant_id),
        FOREIGN KEY(staff_id,tenant_id) REFERENCES role_profiles(id,tenant_id),
        FOREIGN KEY(acknowledged_by,tenant_id) REFERENCES role_profiles(id,tenant_id),
        UNIQUE(tenant_id,client_id)
      )
    """)
    op.execute("ALTER TABLE bus_crew_reports ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE bus_crew_reports FORCE ROW LEVEL SECURITY")
    op.execute("""CREATE POLICY crew_scope ON bus_crew_reports USING
        (tenant_id=current_setting('app.tenant_id', true))""")
    op.execute("GRANT SELECT,INSERT,UPDATE(acknowledged_by,acknowledged_at) ON bus_crew_reports TO nexus_app")


def downgrade() -> None:
    op.drop_table("bus_crew_reports")
    op.drop_column("transport_trips", "dispatch_phone")
