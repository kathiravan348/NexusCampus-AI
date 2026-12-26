"""Record gate checks without allowing a second handover."""

from alembic import op

revision = "0195_gate_pickup"
down_revision = "0194_trip_policy_names"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE gate_pickups (
          id varchar(128) PRIMARY KEY, tenant_id varchar(128) NOT NULL,
          learner_id varchar(128) NOT NULL, staff_id varchar(128) NOT NULL,
          guardian_id varchar(128), day date NOT NULL, dismissal varchar(5),
          device_id varchar(128) NOT NULL CHECK(length(device_id)>0),
          client_id uuid NOT NULL, at timestamptz NOT NULL,
          FOREIGN KEY(learner_id,tenant_id) REFERENCES learners(id,tenant_id),
          FOREIGN KEY(staff_id,tenant_id) REFERENCES role_profiles(id,tenant_id),
          FOREIGN KEY(guardian_id,tenant_id) REFERENCES people(id,tenant_id),
          CONSTRAINT uq_gate_pickup_client UNIQUE(tenant_id,client_id))
    """)
    op.execute("""CREATE UNIQUE INDEX uq_gate_pickup_release ON gate_pickups(tenant_id,learner_id,day)
                 WHERE guardian_id IS NOT NULL""")
    op.execute("ALTER TABLE gate_pickups ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE gate_pickups FORCE ROW LEVEL SECURITY")
    op.execute("""CREATE POLICY tenant_isolation ON gate_pickups USING
        (tenant_id=current_setting('app.tenant_id', true))""")
    op.execute("GRANT SELECT,INSERT ON gate_pickups TO nexus_app")
    op.execute("""CREATE TRIGGER gate_pickups_append_only BEFORE UPDATE OR DELETE ON gate_pickups
        FOR EACH ROW EXECUTE FUNCTION m60_gate_log_entries_append_only()""")
    op.execute("""CREATE TRIGGER gate_pickups_no_truncate BEFORE TRUNCATE ON gate_pickups
        FOR EACH STATEMENT EXECUTE FUNCTION m60_gate_log_entries_append_only()""")


def downgrade() -> None:
    op.drop_table("gate_pickups")
