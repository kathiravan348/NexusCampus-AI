"""Provisional learner marks with explicit staff confirmation (NEX-824)."""

from alembic import op

revision = "0181_bus_leaders"
down_revision = "0180_bus_duties"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE transport_trips ADD COLUMN leader_id varchar(128), ADD COLUMN leader_age integer,
        ADD CONSTRAINT fk_trip_leader FOREIGN KEY(leader_id,tenant_id) REFERENCES learners(id,tenant_id),
        ADD CONSTRAINT ck_transport_trips_leader_age CHECK (
            (leader_age IS NULL AND leader_id IS NULL) OR
            (leader_age IS NOT NULL AND leader_age BETWEEN 1 AND 99 AND leader_id IS NOT NULL))
    """)
    op.execute("GRANT UPDATE (leader_id,leader_age) ON transport_trips TO nexus_app")
    op.execute("""
        CREATE TABLE bus_leader_marks (
          id varchar(128) PRIMARY KEY, tenant_id varchar(128) NOT NULL,
          trip_id varchar(128) NOT NULL, leader_id varchar(128) NOT NULL, rider_id varchar(128) NOT NULL,
          stop_id varchar(128) NOT NULL, event text NOT NULL CHECK (event IN ('boarded','alighted')),
          at timestamptz NOT NULL, client_id uuid NOT NULL,
          FOREIGN KEY(trip_id,tenant_id) REFERENCES transport_trips(id,tenant_id),
          FOREIGN KEY(leader_id,tenant_id) REFERENCES learners(id,tenant_id),
          FOREIGN KEY(rider_id,tenant_id) REFERENCES learners(id,tenant_id),
          UNIQUE(tenant_id,client_id), UNIQUE(tenant_id,trip_id,rider_id,event)
        )
    """)
    op.execute("ALTER TABLE bus_leader_marks ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE bus_leader_marks FORCE ROW LEVEL SECURITY")
    op.execute("""CREATE POLICY leader_tenant ON bus_leader_marks USING
        (tenant_id=current_setting('app.tenant_id',true))
        WITH CHECK (tenant_id=current_setting('app.tenant_id',true))""")
    op.execute("GRANT SELECT,INSERT ON bus_leader_marks TO nexus_app")


def downgrade() -> None:
    op.drop_table("bus_leader_marks")
    op.execute("ALTER TABLE transport_trips DROP COLUMN leader_id, DROP COLUMN leader_age")
