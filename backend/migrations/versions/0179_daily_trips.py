"""Scheduled bus driver and original rider list for one-day substitutions (NEX-822)."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY

revision = "0179_daily_trips"
down_revision = "0178_stage9_access"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("transport_trips", sa.Column("driver_staff_profile_id", sa.String(128)))
    op.add_column("transport_trips", sa.Column("scheduled_riders", ARRAY(sa.String(128))))
    op.create_foreign_key(
        "fk_trip_driver",
        "transport_trips",
        "role_profiles",
        ["driver_staff_profile_id", "tenant_id"],
        ["id", "tenant_id"],
    )
    op.execute("""
        CREATE FUNCTION check_trip_substitution() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF OLD.status <> 'scheduled' OR NEW.status <> 'scheduled' THEN
                RAISE EXCEPTION 'Only scheduled trips allow substitution' USING ERRCODE = '42501';
            END IF;
            RETURN NEW;
        END; $$
    """)
    op.execute("""
        CREATE TRIGGER scheduled_substitutions BEFORE UPDATE OF vehicle_id, driver_staff_profile_id
        ON transport_trips FOR EACH ROW EXECUTE FUNCTION check_trip_substitution()
    """)
    op.execute("GRANT UPDATE (vehicle_id, driver_staff_profile_id) ON transport_trips TO nexus_app")


def downgrade() -> None:
    op.execute("REVOKE UPDATE (vehicle_id, driver_staff_profile_id) ON transport_trips FROM nexus_app")
    op.execute("DROP TRIGGER scheduled_substitutions ON transport_trips")
    op.execute("DROP FUNCTION check_trip_substitution()")
    op.drop_constraint("fk_trip_driver", "transport_trips", type_="foreignkey")
    op.drop_column("transport_trips", "scheduled_riders")
    op.drop_column("transport_trips", "driver_staff_profile_id")
