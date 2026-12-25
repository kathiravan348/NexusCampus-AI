"""Append-only same-day pickup decisions and acknowledgements."""

from alembic import op

revision = "0184_pickup"
down_revision = "0183_bus_clearance"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE bus_pickup_actions (
          id varchar(128) PRIMARY KEY, tenant_id varchar(128) NOT NULL, trip_id varchar(128) NOT NULL,
          learner_id varchar(128) NOT NULL, person_id varchar(128) NOT NULL,
          step text NOT NULL CHECK(step IN ('family','school','bus','gate')),
          at timestamptz NOT NULL,
          FOREIGN KEY(trip_id,tenant_id) REFERENCES transport_trips(id,tenant_id),
          FOREIGN KEY(learner_id,tenant_id) REFERENCES learners(id,tenant_id),
          FOREIGN KEY(person_id,tenant_id) REFERENCES people(id,tenant_id),
          CONSTRAINT uq_bus_pickup_step UNIQUE(tenant_id,trip_id,learner_id,step))
    """)
    op.execute("ALTER TABLE bus_pickup_actions ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE bus_pickup_actions FORCE ROW LEVEL SECURITY")
    op.execute("""CREATE POLICY tenant_isolation ON bus_pickup_actions USING
        (tenant_id=current_setting('app.tenant_id', true))""")
    op.execute("GRANT SELECT,INSERT ON bus_pickup_actions TO nexus_app")


def downgrade() -> None:
    op.drop_table("bus_pickup_actions")
