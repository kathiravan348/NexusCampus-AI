"""M66 trip buses, small groups, append-only placements and student bus leader marks."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0188_trip_groups"
down_revision: str | None = "0187_journey_checkpoints"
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
        "trip_buses",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("label", sa.Text(), nullable=False),
        sa.Column("seats", sa.Integer(), nullable=False),
        sa.Column("vehicle_id", sa.String(128), nullable=True),
        sa.Column("student_leader_learner_id", sa.String(128), nullable=True),
        sa.Column("student_leader_min_age", sa.Integer(), nullable=True),
        sa.Column("student_leader_active", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(["vehicle_id", "tenant_id"], ["vehicles.id", "vehicles.tenant_id"]),
        sa.ForeignKeyConstraint(["student_leader_learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_buses_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "trip_id", "trip_version", "position", name="uq_trip_buses_order"),
        sa.CheckConstraint("position BETWEEN 0 AND 19", name=op.f("ck_trip_buses_rule_1")),
        sa.CheckConstraint(_label("label", 80), name=op.f("ck_trip_buses_rule_2")),
        sa.CheckConstraint("seats BETWEEN 1 AND 200", name=op.f("ck_trip_buses_rule_3")),
        sa.CheckConstraint(
            "(student_leader_learner_id IS NULL) = (student_leader_min_age IS NULL)",
            name=op.f("ck_trip_buses_rule_4"),
        ),
        sa.CheckConstraint(
            "student_leader_min_age IS NULL OR student_leader_min_age BETWEEN 1 AND 99",
            name=op.f("ck_trip_buses_rule_5"),
        ),
        sa.CheckConstraint(
            "NOT student_leader_active OR student_leader_learner_id IS NOT NULL",
            name=op.f("ck_trip_buses_rule_6"),
        ),
    )
    op.create_index("ix_trip_buses_trip_ver", "trip_buses", ["tenant_id", "trip_id", "trip_version"])

    op.create_table(
        "trip_groups",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("bus_id", sa.String(128), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("label", sa.Text(), nullable=False),
        sa.Column("staff_profile_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(["bus_id", "tenant_id"], ["trip_buses.id", "trip_buses.tenant_id"]),
        sa.ForeignKeyConstraint(["staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_groups_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "trip_id", "trip_version", "position", name="uq_trip_groups_order"),
        sa.CheckConstraint("position BETWEEN 0 AND 49", name=op.f("ck_trip_groups_rule_1")),
        sa.CheckConstraint(_label("label", 80), name=op.f("ck_trip_groups_rule_2")),
    )
    op.create_index("ix_trip_groups_trip_ver", "trip_groups", ["tenant_id", "trip_id", "trip_version"])

    op.create_table(
        "trip_placements",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("person_kind", sa.Text(), nullable=False),
        sa.Column("person_ref_id", sa.String(128), nullable=False),
        sa.Column("bus_id", sa.String(128), nullable=False),
        sa.Column("group_id", sa.String(128), nullable=True),
        sa.Column("effective_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("recorded_by_staff_profile_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(["bus_id", "tenant_id"], ["trip_buses.id", "trip_buses.tenant_id"]),
        sa.ForeignKeyConstraint(["group_id", "tenant_id"], ["trip_groups.id", "trip_groups.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.CheckConstraint("person_kind IN ('learner','staff','helper')", name=op.f("ck_trip_placements_rule_1")),
        sa.CheckConstraint("person_kind <> 'learner' OR group_id IS NOT NULL", name=op.f("ck_trip_placements_rule_2")),
    )
    op.create_index(
        "ix_trip_placements_trip_ver", "trip_placements", ["tenant_id", "trip_id", "trip_version", "effective_at", "id"]
    )

    op.create_table(
        "trip_student_leader_marks",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("bus_id", sa.String(128), nullable=False),
        sa.Column("checkpoint_id", sa.String(128), nullable=False),
        sa.Column("leader_learner_id", sa.String(128), nullable=False),
        sa.Column("rider_learner_id", sa.String(128), nullable=False),
        sa.Column("event", sa.Text(), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(["bus_id", "tenant_id"], ["trip_buses.id", "trip_buses.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["checkpoint_id", "tenant_id"], ["trip_journey_checkpoints.id", "trip_journey_checkpoints.tenant_id"]
        ),
        sa.ForeignKeyConstraint(["leader_learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["rider_learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_student_leader_marks_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_trip_student_leader_marks_client"),
        sa.CheckConstraint("event IN ('boarded','got_off')", name=op.f("ck_trip_student_leader_marks_rule_1")),
    )
    op.create_index(
        "ix_trip_student_leader_marks_bus",
        "trip_student_leader_marks",
        ["tenant_id", "bus_id", "checkpoint_id", "recorded_at", "id"],
    )

    op.add_column("trip_journey_marks", sa.Column("bus_id", sa.String(128), nullable=True))
    op.add_column("trip_journey_marks", sa.Column("group_id", sa.String(128), nullable=True))
    op.add_column("trip_journey_marks", sa.Column("student_leader_mark_id", sa.String(128), nullable=True))
    op.create_foreign_key(
        "fk_trip_journey_marks_bus", "trip_journey_marks", "trip_buses", ["bus_id", "tenant_id"], ["id", "tenant_id"]
    )
    op.create_foreign_key(
        "fk_trip_journey_marks_group",
        "trip_journey_marks",
        "trip_groups",
        ["group_id", "tenant_id"],
        ["id", "tenant_id"],
    )
    op.create_foreign_key(
        "fk_trip_journey_marks_sl_mark",
        "trip_journey_marks",
        "trip_student_leader_marks",
        ["student_leader_mark_id", "tenant_id"],
        ["id", "tenant_id"],
    )
    op.create_unique_constraint(
        "uq_trip_journey_marks_sl_mark", "trip_journey_marks", ["tenant_id", "student_leader_mark_id"]
    )

    for table in ("trip_buses", "trip_groups", "trip_placements", "trip_student_leader_marks"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT, INSERT ON {table} TO nexus_app")

    op.execute(
        "GRANT UPDATE (label, seats, vehicle_id, student_leader_learner_id, student_leader_min_age, "
        "student_leader_active) ON trip_buses TO nexus_app"
    )
    op.execute("GRANT DELETE ON trip_buses, trip_groups TO nexus_app")

    for table in ("trip_placements", "trip_student_leader_marks"):
        op.execute(
            f"CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table} FOR EACH ROW EXECUTE "
            "FUNCTION m66_append_only()"
        )
        op.execute(
            f"CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table} FOR EACH STATEMENT EXECUTE "
            "FUNCTION m66_append_only()"
        )


def downgrade() -> None:
    op.drop_constraint("uq_trip_journey_marks_sl_mark", "trip_journey_marks", type_="unique")
    op.drop_constraint("fk_trip_journey_marks_sl_mark", "trip_journey_marks", type_="foreignkey")
    op.drop_constraint("fk_trip_journey_marks_group", "trip_journey_marks", type_="foreignkey")
    op.drop_constraint("fk_trip_journey_marks_bus", "trip_journey_marks", type_="foreignkey")
    op.drop_column("trip_journey_marks", "student_leader_mark_id")
    op.drop_column("trip_journey_marks", "group_id")
    op.drop_column("trip_journey_marks", "bus_id")
    op.drop_table("trip_student_leader_marks")
    op.drop_table("trip_placements")
    op.drop_table("trip_groups")
    op.drop_table("trip_buses")
