"""M66 long journeys, institution driving rules and hired buses with sealed driver contact (NEX-835)."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0191_trip_travel"
down_revision: str | None = "0190_trip_movements"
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
    op.add_column(
        "trip_buses",
        sa.Column("is_hired", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column("trip_buses", sa.Column("school_phone", sa.String(20), nullable=True))
    op.create_check_constraint(
        op.f("ck_trip_buses_rule_7"),
        "trip_buses",
        r"school_phone IS NULL OR school_phone ~ '^\+[1-9][0-9]{6,14}$'",
    )
    op.create_check_constraint(
        op.f("ck_trip_buses_rule_8"),
        "trip_buses",
        "NOT (is_hired AND vehicle_id IS NOT NULL)",
    )
    op.execute("GRANT UPDATE (is_hired, school_phone) ON trip_buses TO nexus_app")

    op.create_table(
        "institution_driving_rules",
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True, nullable=False),
        sa.Column("institution_id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("max_drive_minutes", sa.Integer(), nullable=False),
        sa.Column("min_break_minutes", sa.Integer(), nullable=False),
        sa.Column("max_daily_drive_minutes", sa.Integer(), nullable=False),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("verified_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["institution_id", "tenant_id"], ["institutions.id", "institutions.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["verified_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.CheckConstraint("max_drive_minutes BETWEEN 30 AND 720", name=op.f("ck_institution_driving_rules_rule_1")),
        sa.CheckConstraint("min_break_minutes BETWEEN 5 AND 240", name=op.f("ck_institution_driving_rules_rule_2")),
        sa.CheckConstraint(
            "max_daily_drive_minutes BETWEEN 60 AND 1440 AND max_daily_drive_minutes >= max_drive_minutes",
            name=op.f("ck_institution_driving_rules_rule_3"),
        ),
        sa.CheckConstraint(_label("source", 200), name=op.f("ck_institution_driving_rules_rule_4")),
    )

    op.create_table(
        "trip_bus_stops",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("bus_id", sa.String(128), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("place", sa.Text(), nullable=False),
        sa.Column("planned_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("minutes", sa.Integer(), nullable=False),
        sa.Column("checkpoint_id", sa.String(128), nullable=True),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(["bus_id", "tenant_id"], ["trip_buses.id", "trip_buses.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["checkpoint_id", "tenant_id"],
            ["trip_journey_checkpoints.id", "trip_journey_checkpoints.tenant_id"],
        ),
        sa.UniqueConstraint("tenant_id", "bus_id", "position", name="uq_trip_bus_stops_order"),
        sa.CheckConstraint("position BETWEEN 0 AND 49", name=op.f("ck_trip_bus_stops_rule_1")),
        sa.CheckConstraint("kind IN ('rest','meal','driver_change')", name=op.f("ck_trip_bus_stops_rule_2")),
        sa.CheckConstraint(_label("place", 100), name=op.f("ck_trip_bus_stops_rule_3")),
        sa.CheckConstraint("minutes BETWEEN 5 AND 480", name=op.f("ck_trip_bus_stops_rule_4")),
    )
    op.create_index("ix_trip_bus_stops_trip_ver", "trip_bus_stops", ["tenant_id", "trip_id", "trip_version"])

    op.create_table(
        "trip_bus_drivers",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("bus_id", sa.String(128), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("role", sa.Text(), nullable=False),
        sa.Column("staff_profile_id", sa.String(128), nullable=True),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(["bus_id", "tenant_id"], ["trip_buses.id", "trip_buses.tenant_id"]),
        sa.ForeignKeyConstraint(["staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "bus_id", "position", name="uq_trip_bus_drivers_order"),
        sa.CheckConstraint("position BETWEEN 0 AND 19", name=op.f("ck_trip_bus_drivers_rule_1")),
        sa.CheckConstraint("role IN ('primary','relief')", name=op.f("ck_trip_bus_drivers_rule_2")),
        sa.CheckConstraint("ends_at > starts_at", name=op.f("ck_trip_bus_drivers_rule_3")),
    )
    op.create_index("ix_trip_bus_drivers_trip_ver", "trip_bus_drivers", ["tenant_id", "trip_id", "trip_version"])
    op.create_index("ix_trip_bus_drivers_staff", "trip_bus_drivers", ["tenant_id", "staff_profile_id", "starts_at"])

    op.create_table(
        "trip_hired_buses",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("bus_id", sa.String(128), nullable=False),
        sa.Column("company", sa.Text(), nullable=False),
        sa.Column("plate", sa.Text(), nullable=False),
        sa.Column("seats", sa.Integer(), nullable=False),
        sa.Column("driver_name", sa.Text(), nullable=False),
        sa.Column("driver_phone", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by_staff_profile_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(["bus_id", "tenant_id"], ["trip_buses.id", "trip_buses.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["updated_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("tenant_id", "bus_id", name="uq_trip_hired_buses_bus"),
        sa.CheckConstraint(_label("company", 120), name=op.f("ck_trip_hired_buses_rule_1")),
        sa.CheckConstraint(
            "plate COLLATE \"C\" ~ '^[A-Z0-9][A-Z0-9 -]{1,14}$'", name=op.f("ck_trip_hired_buses_rule_2")
        ),
        sa.CheckConstraint("seats BETWEEN 1 AND 200", name=op.f("ck_trip_hired_buses_rule_3")),
        sa.CheckConstraint("m87_valid_ciphertext(driver_name)", name=op.f("ck_trip_hired_buses_driver_name_sealed")),
        sa.CheckConstraint("m87_valid_ciphertext(driver_phone)", name=op.f("ck_trip_hired_buses_driver_phone_sealed")),
    )
    op.create_index("ix_trip_hired_buses_trip_ver", "trip_hired_buses", ["tenant_id", "trip_id", "trip_version"])

    op.create_table(
        "trip_bus_papers",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("bus_id", sa.String(128), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("last4", sa.String(4), nullable=False),
        sa.Column("valid_until", sa.Date(), nullable=False),
        sa.Column("checked_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(["bus_id", "tenant_id"], ["trip_buses.id", "trip_buses.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["checked_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("tenant_id", "bus_id", "kind", name="uq_trip_bus_papers_kind"),
        sa.CheckConstraint(
            "kind IN ('registration','insurance','permit','fitness','driver_licence')",
            name=op.f("ck_trip_bus_papers_rule_1"),
        ),
        sa.CheckConstraint("last4 ~ '^[A-Za-z0-9]{4}$'", name=op.f("ck_trip_bus_papers_rule_2")),
    )
    op.create_index("ix_trip_bus_papers_trip_ver", "trip_bus_papers", ["tenant_id", "trip_id", "trip_version"])

    for table in (
        "institution_driving_rules",
        "trip_bus_stops",
        "trip_bus_drivers",
        "trip_hired_buses",
        "trip_bus_papers",
    ):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_policy ON {table} FOR ALL "
            f"USING (tenant_id = current_setting('app.tenant_id', true)) "
            f"WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )

    op.execute("GRANT SELECT, INSERT, UPDATE ON institution_driving_rules TO nexus_app")
    op.execute("GRANT SELECT, INSERT, DELETE ON trip_bus_stops, trip_bus_drivers TO nexus_app")
    op.execute("GRANT UPDATE (checkpoint_id) ON trip_bus_stops TO nexus_app")
    # A long-journey stop is placed between existing count points, so later points move one place on.
    op.execute("GRANT UPDATE (position) ON trip_journey_checkpoints TO nexus_app")
    op.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON trip_hired_buses, trip_bus_papers TO nexus_app")


def downgrade() -> None:
    op.execute("REVOKE UPDATE (position) ON trip_journey_checkpoints FROM nexus_app")
    op.drop_table("trip_bus_papers")
    op.drop_table("trip_hired_buses")
    op.drop_table("trip_bus_drivers")
    op.drop_table("trip_bus_stops")
    op.drop_table("institution_driving_rules")
    op.drop_constraint(op.f("ck_trip_buses_rule_8"), "trip_buses", type_="check")
    op.drop_constraint(op.f("ck_trip_buses_rule_7"), "trip_buses", type_="check")
    op.drop_column("trip_buses", "school_phone")
    op.drop_column("trip_buses", "is_hired")
