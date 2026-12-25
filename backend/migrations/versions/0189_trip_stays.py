"""M66 overnight stays: rooms, append-only room placements, night duties and stay checkpoints (NEX-833)."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0189_trip_stays"
down_revision: str | None = "0188_trip_groups"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\3000\FEFF'"
)


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def upgrade() -> None:
    op.create_table(
        "trip_stay_rooms",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("stay_place", sa.Text(), nullable=False),
        sa.Column("label", sa.Text(), nullable=False),
        sa.Column("beds", sa.Integer(), nullable=False),
        sa.Column("occupant_kind", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_stay_rooms_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "trip_id", "trip_version", "position", name="uq_trip_stay_rooms_order"),
        sa.CheckConstraint("position BETWEEN 0 AND 99", name=op.f("ck_trip_stay_rooms_rule_1")),
        sa.CheckConstraint(_label("stay_place", 100), name=op.f("ck_trip_stay_rooms_rule_2")),
        sa.CheckConstraint(_label("label", 60), name=op.f("ck_trip_stay_rooms_rule_3")),
        sa.CheckConstraint("beds BETWEEN 1 AND 30", name=op.f("ck_trip_stay_rooms_rule_4")),
        sa.CheckConstraint("occupant_kind IN ('learner','staff')", name=op.f("ck_trip_stay_rooms_rule_5")),
    )
    op.create_index("ix_trip_stay_rooms_trip_ver", "trip_stay_rooms", ["tenant_id", "trip_id", "trip_version"])

    op.create_table(
        "trip_room_placements",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("person_kind", sa.Text(), nullable=False),
        sa.Column("person_ref_id", sa.String(128), nullable=False),
        sa.Column("room_id", sa.String(128), nullable=False),
        sa.Column("from_night", sa.Date(), nullable=False),
        sa.Column("change_reason", sa.Text(), nullable=True),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("recorded_by_staff_profile_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(["room_id", "tenant_id"], ["trip_stay_rooms.id", "trip_stay_rooms.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.CheckConstraint("person_kind IN ('learner','staff','helper')", name=op.f("ck_trip_room_placements_rule_1")),
        sa.CheckConstraint(
            "change_reason IS NULL OR change_reason IN "
            "('rebalance','supervision','maintenance','family_request','other')",
            name=op.f("ck_trip_room_placements_rule_2"),
        ),
    )
    op.create_index(
        "ix_trip_room_placements_trip_ver",
        "trip_room_placements",
        ["tenant_id", "trip_id", "trip_version", "from_night", "recorded_at", "id"],
    )

    op.create_table(
        "trip_night_duties",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("night", sa.Date(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("staff_profile_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(["staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint(
            "tenant_id", "trip_id", "trip_version", "night", "staff_profile_id", name="uq_trip_night_duties_staff"
        ),
        sa.CheckConstraint("position BETWEEN 0 AND 19", name=op.f("ck_trip_night_duties_rule_1")),
    )
    op.create_index(
        "ix_trip_night_duties_trip_ver_night",
        "trip_night_duties",
        ["tenant_id", "trip_id", "trip_version", "night"],
    )

    op.add_column("trip_journey_checkpoints", sa.Column("stay_night", sa.Date(), nullable=True))
    op.drop_constraint(op.f("ck_trip_journey_checkpoints_rule_1"), "trip_journey_checkpoints", type_="check")
    op.drop_constraint(op.f("ck_trip_journey_checkpoints_rule_2"), "trip_journey_checkpoints", type_="check")
    op.create_check_constraint(
        op.f("ck_trip_journey_checkpoints_rule_1"), "trip_journey_checkpoints", "position BETWEEN 0 AND 199"
    )
    op.create_check_constraint(
        op.f("ck_trip_journey_checkpoints_rule_2"),
        "trip_journey_checkpoints",
        "kind IN ('departure','bus','stop','activity','return','night_check','morning_check')",
    )
    op.create_check_constraint(
        op.f("ck_trip_journey_checkpoints_rule_5"),
        "trip_journey_checkpoints",
        "(kind IN ('night_check','morning_check')) = (stay_night IS NOT NULL)",
    )
    op.create_unique_constraint(
        "uq_trip_journey_checkpoints_stay",
        "trip_journey_checkpoints",
        ["tenant_id", "trip_id", "trip_version", "kind", "stay_night"],
    )

    for table in ("trip_stay_rooms", "trip_room_placements", "trip_night_duties"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_policy ON {table} FOR ALL "
            f"USING (tenant_id = current_setting('app.tenant_id', true)) "
            f"WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )

    op.execute(
        "CREATE TRIGGER trip_room_placements_append_only "
        "BEFORE UPDATE OR DELETE ON trip_room_placements "
        "FOR EACH ROW EXECUTE FUNCTION m66_append_only()"
    )
    op.execute(
        "CREATE TRIGGER trip_room_placements_no_truncate BEFORE TRUNCATE ON trip_room_placements "
        "FOR EACH STATEMENT EXECUTE FUNCTION m66_append_only()"
    )
    op.execute("GRANT SELECT, INSERT, DELETE ON trip_stay_rooms, trip_night_duties TO nexus_app")
    op.execute("GRANT SELECT, INSERT ON trip_room_placements TO nexus_app")


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS trip_room_placements_append_only ON trip_room_placements")
    op.drop_constraint("uq_trip_journey_checkpoints_stay", "trip_journey_checkpoints", type_="unique")
    op.drop_constraint(op.f("ck_trip_journey_checkpoints_rule_5"), "trip_journey_checkpoints", type_="check")
    op.drop_constraint(op.f("ck_trip_journey_checkpoints_rule_2"), "trip_journey_checkpoints", type_="check")
    op.drop_constraint(op.f("ck_trip_journey_checkpoints_rule_1"), "trip_journey_checkpoints", type_="check")
    op.create_check_constraint(
        op.f("ck_trip_journey_checkpoints_rule_1"), "trip_journey_checkpoints", "position BETWEEN 0 AND 49"
    )
    op.create_check_constraint(
        op.f("ck_trip_journey_checkpoints_rule_2"),
        "trip_journey_checkpoints",
        "kind IN ('departure','bus','stop','activity','return')",
    )
    op.drop_column("trip_journey_checkpoints", "stay_night")
    op.drop_table("trip_night_duties")
    op.drop_table("trip_room_placements")
    op.drop_table("trip_stay_rooms")
