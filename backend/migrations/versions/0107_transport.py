"""M52 transport and append-only boarding scans."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY

revision: str = "0107_transport"
down_revision: str | None = "0106_shop"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def upgrade() -> None:
    op.create_table(
        "transport_routes",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("campus_id", sa.String(128), nullable=False),
        sa.Column("code", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("direction", sa.Text(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_transport_routes_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "code", name="uq_transport_routes_tenant_code"),
        sa.CheckConstraint("code COLLATE \"C\" ~ '^[A-Z0-9][A-Z0-9-]{0,15}$'", name=op.f("ck_transport_routes_rule_1")),
        sa.CheckConstraint(_label("name", 200), name=op.f("ck_transport_routes_rule_2")),
        sa.CheckConstraint("direction IN ('to_campus','from_campus')", name=op.f("ck_transport_routes_rule_3")),
    )
    op.create_index("ix_transport_routes_tenant_code", "transport_routes", ["tenant_id", "code"])
    op.create_table(
        "transport_route_stops",
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True, nullable=False),
        sa.Column("route_id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("stop_order", sa.Integer(), nullable=False),
        sa.Column("scheduled_time", sa.Text(), nullable=False),
        sa.Column("latitude", sa.Double(), nullable=False),
        sa.Column("longitude", sa.Double(), nullable=False),
        sa.ForeignKeyConstraint(["route_id", "tenant_id"], ["transport_routes.id", "transport_routes.tenant_id"]),
        sa.UniqueConstraint(
            "tenant_id",
            "route_id",
            "stop_order",
            name="uq_transport_route_stops_tenant_route_id_stop_order",
            deferrable=True,
            initially="DEFERRED",
        ),
        sa.CheckConstraint(_label("name", 80), name=op.f("ck_transport_route_stops_rule_1")),
        sa.CheckConstraint("stop_order BETWEEN 1 AND 60", name=op.f("ck_transport_route_stops_rule_2")),
        sa.CheckConstraint(
            "scheduled_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'",
            name=op.f("ck_transport_route_stops_rule_3"),
        ),
        sa.CheckConstraint("latitude BETWEEN -90 AND 90", name=op.f("ck_transport_route_stops_rule_4")),
        sa.CheckConstraint("longitude BETWEEN -180 AND 180", name=op.f("ck_transport_route_stops_rule_5")),
    )
    op.create_table(
        "vehicles",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("plate", sa.Text(), nullable=False),
        sa.Column("seats", sa.Integer(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("tracker_provider", sa.Text(), nullable=True),
        sa.Column("fitness_certificate_expires_on", sa.Date(), nullable=True),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_vehicles_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "plate", name="uq_vehicles_tenant_plate"),
        sa.CheckConstraint("plate COLLATE \"C\" ~ '^[A-Z0-9][A-Z0-9 -]{1,14}$'", name=op.f("ck_vehicles_rule_1")),
        sa.CheckConstraint("seats BETWEEN 4 AND 90", name=op.f("ck_vehicles_rule_2")),
        sa.CheckConstraint("kind IN ('bus','minibus','van','car')", name=op.f("ck_vehicles_rule_3")),
        sa.CheckConstraint(_label("tracker_provider", 40), name=op.f("ck_vehicles_rule_4")),
    )
    op.create_index("ix_vehicles_tenant_plate", "vehicles", ["tenant_id", "plate"])
    op.create_table(
        "driver_assignments",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("vehicle_id", sa.String(128), nullable=False),
        sa.Column("driver_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("attendant_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("valid_from", sa.Date(), nullable=False),
        sa.Column("valid_to", sa.Date(), nullable=True),
        sa.ForeignKeyConstraint(["vehicle_id", "tenant_id"], ["vehicles.id", "vehicles.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["driver_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.ForeignKeyConstraint(
            ["attendant_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_driver_assignments_ref_tenant"),
        sa.CheckConstraint(
            "attendant_staff_profile_id <> driver_staff_profile_id",
            name=op.f("ck_driver_assignments_rule_1"),
        ),
        sa.CheckConstraint("valid_to >= valid_from", name=op.f("ck_driver_assignments_rule_2")),
    )
    op.create_index("ix_driver_assignments_tenant_vehicle_id", "driver_assignments", ["tenant_id", "vehicle_id"])
    op.create_table(
        "stop_assignments",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("route_id", sa.String(128), nullable=False),
        sa.Column("stop_id", sa.String(128), nullable=False),
        sa.Column("valid_from", sa.Date(), nullable=False),
        sa.Column("valid_to", sa.Date(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["route_id", "stop_id", "tenant_id"],
            ["transport_route_stops.route_id", "transport_route_stops.id", "transport_route_stops.tenant_id"],
            name="fk_stop_assignments_route_stop_tenant",
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_stop_assignments_ref_tenant"),
        sa.CheckConstraint("valid_to >= valid_from", name=op.f("ck_stop_assignments_rule_1")),
    )
    op.create_index("ix_stop_assignments_tenant_learner_id", "stop_assignments", ["tenant_id", "learner_id"])
    op.create_index("ix_stop_assignments_tenant_route_id", "stop_assignments", ["tenant_id", "route_id"])
    op.create_table(
        "transport_trips",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("route_id", sa.String(128), nullable=False),
        sa.Column("vehicle_id", sa.String(128), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("delay_minutes", sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(["route_id", "tenant_id"], ["transport_routes.id", "transport_routes.tenant_id"]),
        sa.ForeignKeyConstraint(["vehicle_id", "tenant_id"], ["vehicles.id", "vehicles.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_transport_trips_ref_tenant"),
        sa.CheckConstraint(
            "status IN ('scheduled','running','completed','cancelled')",
            name=op.f("ck_transport_trips_rule_1"),
        ),
        sa.CheckConstraint(
            "(status IN ('running','completed')) = (started_at IS NOT NULL)",
            name=op.f("ck_transport_trips_rule_2"),
        ),
        sa.CheckConstraint("(status = 'completed') = (ended_at IS NOT NULL)", name=op.f("ck_transport_trips_rule_3")),
        sa.CheckConstraint("ended_at >= started_at", name=op.f("ck_transport_trips_rule_4")),
        sa.CheckConstraint("delay_minutes BETWEEN 0 AND 600", name=op.f("ck_transport_trips_rule_5")),
    )
    op.create_index("ix_transport_trips_tenant_route_id_date", "transport_trips", ["tenant_id", "route_id", "date"])
    op.create_index("ix_transport_trips_tenant_vehicle_id", "transport_trips", ["tenant_id", "vehicle_id"])
    op.create_table(
        "vehicle_positions",
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True, nullable=False),
        sa.Column("trip_id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("vehicle_id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), primary_key=True, nullable=False),
        sa.Column("latitude", sa.Double(), nullable=False),
        sa.Column("longitude", sa.Double(), nullable=False),
        sa.Column("speed_kph", sa.Double(), nullable=True),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["transport_trips.id", "transport_trips.tenant_id"]),
        sa.ForeignKeyConstraint(["vehicle_id", "tenant_id"], ["vehicles.id", "vehicles.tenant_id"]),
        sa.CheckConstraint("latitude BETWEEN -90 AND 90", name=op.f("ck_vehicle_positions_rule_1")),
        sa.CheckConstraint("longitude BETWEEN -180 AND 180", name=op.f("ck_vehicle_positions_rule_2")),
        sa.CheckConstraint("speed_kph BETWEEN 0 AND 200", name=op.f("ck_vehicle_positions_rule_3")),
    )
    op.create_index("ix_vehicle_positions_tenant_trip_id_at", "vehicle_positions", ["tenant_id", "trip_id", "at"])
    op.create_index("ix_vehicle_positions_tenant_vehicle_id", "vehicle_positions", ["tenant_id", "vehicle_id"])
    op.create_table(
        "boarding_scans",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("stop_id", sa.String(128), nullable=False),
        sa.Column("event", sa.Text(), nullable=False),
        sa.Column("method", sa.Text(), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(128), nullable=True),
        sa.Column("recorded_by_staff_profile_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["transport_trips.id", "transport_trips.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_boarding_scans_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_boarding_scans_tenant_client_id"),
        sa.CheckConstraint("event IN ('boarded','alighted','absent')", name=op.f("ck_boarding_scans_rule_1")),
        sa.CheckConstraint("method IN ('card','qr','manual')", name=op.f("ck_boarding_scans_rule_2")),
    )
    op.create_index("ix_boarding_scans_tenant_trip_id_at", "boarding_scans", ["tenant_id", "trip_id", "at"])
    op.create_index("ix_boarding_scans_tenant_learner_id", "boarding_scans", ["tenant_id", "learner_id"])
    op.create_table(
        "delay_alerts",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("delay_minutes", sa.Integer(), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("sent_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("recipients", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["transport_trips.id", "transport_trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["sent_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_delay_alerts_ref_tenant"),
        sa.CheckConstraint("delay_minutes BETWEEN 1 AND 600", name=op.f("ck_delay_alerts_rule_1")),
        sa.CheckConstraint(_label("message", 300), name=op.f("ck_delay_alerts_rule_2")),
        sa.CheckConstraint("recipients >= 0", name=op.f("ck_delay_alerts_rule_3")),
    )
    op.create_index("ix_delay_alerts_tenant_trip_id", "delay_alerts", ["tenant_id", "trip_id"])
    op.create_index("ix_delay_alerts_tenant_sent_at", "delay_alerts", ["tenant_id", "sent_at"])
    op.create_table(
        "route_suggestions",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("route_id", sa.String(128), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("reasons", ARRAY(sa.Text()), nullable=False),
        sa.Column("decision", sa.Text(), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["route_id", "tenant_id"], ["transport_routes.id", "transport_routes.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_route_suggestions_ref_tenant"),
        sa.CheckConstraint("kind IN ('reorder_stops','delay_prediction')", name=op.f("ck_route_suggestions_rule_1")),
        sa.CheckConstraint(_label("summary", 500), name=op.f("ck_route_suggestions_rule_2")),
        sa.CheckConstraint(
            "cardinality(reasons) BETWEEN 1 AND 5 AND array_ndims(reasons) = 1 "
            "AND array_lower(reasons, 1) = 1 AND array_position(reasons, NULL) IS NULL",
            name=op.f("ck_route_suggestions_rule_3"),
        ),
        sa.CheckConstraint(_label("reasons[1]", 300), name=op.f("ck_route_suggestions_rule_4")),
        sa.CheckConstraint(_label("reasons[2]", 300), name=op.f("ck_route_suggestions_rule_5")),
        sa.CheckConstraint(_label("reasons[3]", 300), name=op.f("ck_route_suggestions_rule_6")),
        sa.CheckConstraint(_label("reasons[4]", 300), name=op.f("ck_route_suggestions_rule_7")),
        sa.CheckConstraint(_label("reasons[5]", 300), name=op.f("ck_route_suggestions_rule_8")),
        sa.CheckConstraint(
            "decision IN ('pending','accepted','edited','rejected')",
            name=op.f("ck_route_suggestions_rule_9"),
        ),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)",
            name=op.f("ck_route_suggestions_rule_10"),
        ),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_at IS NOT NULL)",
            name=op.f("ck_route_suggestions_rule_11"),
        ),
        sa.CheckConstraint("decided_at >= created_at", name=op.f("ck_route_suggestions_rule_12")),
    )
    op.create_index("ix_route_suggestions_tenant_created_at", "route_suggestions", ["tenant_id", "created_at"])
    op.create_index("ix_route_suggestions_tenant_route_id", "route_suggestions", ["tenant_id", "route_id"])
    for table in (
        "transport_routes",
        "transport_route_stops",
        "vehicles",
        "driver_assignments",
        "stop_assignments",
        "transport_trips",
        "vehicle_positions",
        "boarding_scans",
        "delay_alerts",
        "route_suggestions",
    ):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = "
            "current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = "
            "current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
        if table not in ("vehicle_positions", "route_suggestions"):
            op.execute(f"GRANT INSERT ON {table} TO nexus_app")
    op.execute("GRANT UPDATE (campus_id, code, name, direction, active) ON transport_routes TO nexus_app")
    op.execute(
        "GRANT UPDATE (name, stop_order, scheduled_time, latitude, longitude) ON transport_route_stops TO nexus_app"
    )
    op.execute(
        "GRANT UPDATE (plate, seats, kind, tracker_provider, fitness_certificate_expires_on, active)"
        " ON vehicles TO nexus_app"
    )
    op.execute("GRANT UPDATE (valid_to) ON stop_assignments TO nexus_app")
    op.execute("GRANT UPDATE (status, started_at, ended_at, delay_minutes) ON transport_trips TO nexus_app")
    op.execute("GRANT UPDATE (decision, decided_by_staff_profile_id, decided_at) ON route_suggestions TO nexus_app")
    op.execute("GRANT DELETE ON transport_route_stops TO nexus_app")
    op.execute("""
        CREATE FUNCTION m52_append_only() RETURNS trigger LANGUAGE plpgsql SET search_path TO pg_catalog AS $$
        BEGIN
            RAISE EXCEPTION 'Record is append-only' USING ERRCODE = 'insufficient_privilege';
        END $$
    """)
    op.execute(
        "CREATE TRIGGER boarding_scans_append_only BEFORE UPDATE OR DELETE ON boarding_scans "
        "FOR EACH ROW EXECUTE FUNCTION m52_append_only()"
    )
    op.execute(
        "CREATE TRIGGER boarding_scans_no_truncate BEFORE TRUNCATE ON boarding_scans "
        "FOR EACH STATEMENT EXECUTE FUNCTION m52_append_only()"
    )


def downgrade() -> None:
    op.drop_table("route_suggestions")
    op.drop_table("delay_alerts")
    op.drop_table("boarding_scans")
    op.drop_table("vehicle_positions")
    op.drop_table("transport_trips")
    op.drop_table("stop_assignments")
    op.drop_table("driver_assignments")
    op.drop_table("vehicles")
    op.drop_table("transport_route_stops")
    op.drop_table("transport_routes")
    op.execute("DROP FUNCTION m52_append_only()")
