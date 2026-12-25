"""Retain the original vehicle and append staff handover confirmations."""

from alembic import op

revision = "0185_bus_transfers"
down_revision = "0184_pickup"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
    CREATE TABLE bus_replacements (
     trip_id varchar(128) PRIMARY KEY, tenant_id varchar(128) NOT NULL,
     original_id varchar(128) NOT NULL, original_driver_id varchar(128),
     vehicle_id varchar(128) NOT NULL, driver_id varchar(128) NOT NULL,
     staff_id varchar(128) NOT NULL, at timestamptz NOT NULL,
     FOREIGN KEY(trip_id,tenant_id) REFERENCES transport_trips(id,tenant_id),
     FOREIGN KEY(original_id,tenant_id) REFERENCES vehicles(id,tenant_id),
     FOREIGN KEY(vehicle_id,tenant_id) REFERENCES vehicles(id,tenant_id),
     FOREIGN KEY(original_driver_id,tenant_id) REFERENCES role_profiles(id,tenant_id),
     FOREIGN KEY(driver_id,tenant_id) REFERENCES role_profiles(id,tenant_id),
     FOREIGN KEY(staff_id,tenant_id) REFERENCES role_profiles(id,tenant_id),
     UNIQUE(trip_id,tenant_id),CHECK(original_id<>vehicle_id))
    """)
    op.execute("""
    CREATE TABLE bus_transfers (
     id varchar(128) PRIMARY KEY, tenant_id varchar(128) NOT NULL, trip_id varchar(128) NOT NULL,
     learner_id varchar(128) NOT NULL, staff_id varchar(128) NOT NULL, at timestamptz NOT NULL,
     client_id uuid NOT NULL,
     FOREIGN KEY(trip_id,tenant_id) REFERENCES bus_replacements(trip_id,tenant_id),
     FOREIGN KEY(learner_id,tenant_id) REFERENCES learners(id,tenant_id),
     FOREIGN KEY(staff_id,tenant_id) REFERENCES role_profiles(id,tenant_id),
     UNIQUE(tenant_id,client_id), UNIQUE(tenant_id,trip_id,learner_id))
    """)
    for name in ("bus_replacements", "bus_transfers"):
        op.execute(f"ALTER TABLE {name} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {name} FORCE ROW LEVEL SECURITY")
        op.execute(f"""CREATE POLICY tenant_isolation ON {name} USING
            (tenant_id=current_setting('app.tenant_id',true))""")
        op.execute(f"GRANT SELECT,INSERT ON {name} TO nexus_app")

    op.execute("""
        CREATE OR REPLACE FUNCTION check_trip_substitution() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF OLD.status = 'running' AND NEW.status = 'running' AND EXISTS (
                SELECT 1 FROM bus_replacements x WHERE x.tenant_id=OLD.tenant_id AND x.trip_id=OLD.id
                 AND x.original_id=OLD.vehicle_id
                 AND x.original_driver_id IS NOT DISTINCT FROM OLD.driver_staff_profile_id
                 AND x.vehicle_id=NEW.vehicle_id AND x.driver_id=NEW.driver_staff_profile_id
            ) THEN RETURN NEW; END IF;
            IF OLD.status <> 'scheduled' OR NEW.status <> 'scheduled' THEN
                RAISE EXCEPTION 'Only scheduled trips allow substitution' USING ERRCODE = '42501';
            END IF;
            RETURN NEW;
        END; $$
    """)


def downgrade() -> None:
    op.execute("""
        CREATE OR REPLACE FUNCTION check_trip_substitution() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF OLD.status <> 'scheduled' OR NEW.status <> 'scheduled' THEN
                RAISE EXCEPTION 'Only scheduled trips allow substitution' USING ERRCODE = '42501';
            END IF;
            RETURN NEW;
        END; $$
    """)
    op.drop_table("bus_transfers")
    op.drop_table("bus_replacements")
