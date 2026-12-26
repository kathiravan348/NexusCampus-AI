"""M66 trip tables of 0189 to 0193: the same tenant policy under its standard name, which the V-1 check looks for."""

from alembic import op

revision = "0194_trip_policy_names"
down_revision = "0193_trip_messages"
branch_labels = None
depends_on = None

TABLES = (
    "trip_stay_rooms",
    "trip_room_placements",
    "trip_night_duties",
    "trip_movement_settings",
    "trip_movements",
    "trip_missing_cases",
    "trip_missing_case_actions",
    "institution_driving_rules",
    "trip_bus_stops",
    "trip_bus_drivers",
    "trip_hired_buses",
    "trip_bus_papers",
    "trip_messages",
)


def upgrade() -> None:
    for table in TABLES:
        op.execute(f"ALTER POLICY tenant_policy ON {table} RENAME TO tenant_isolation")


def downgrade() -> None:
    for table in TABLES:
        op.execute(f"ALTER POLICY tenant_isolation ON {table} RENAME TO tenant_policy")
