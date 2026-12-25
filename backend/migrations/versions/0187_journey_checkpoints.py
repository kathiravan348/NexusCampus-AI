"""M66 journey attendance checkpoints, helpers, append-only marks and departure clearances."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0187_journey_checkpoints"
down_revision: str | None = "0185_bus_transfers"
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
        "trip_journey_checkpoints",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("place", sa.Text(), nullable=False),
        sa.Column("planned_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(
            ["created_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_journey_checkpoints_ref_tenant"),
        sa.UniqueConstraint(
            "tenant_id", "trip_id", "trip_version", "position", name="uq_trip_journey_checkpoints_order"
        ),
        sa.CheckConstraint("position BETWEEN 0 AND 49", name=op.f("ck_trip_journey_checkpoints_rule_1")),
        sa.CheckConstraint(
            "kind IN ('departure','bus','stop','activity','return')",
            name=op.f("ck_trip_journey_checkpoints_rule_2"),
        ),
        sa.CheckConstraint(_label("name", 100), name=op.f("ck_trip_journey_checkpoints_rule_3")),
        sa.CheckConstraint(_label("place", 100), name=op.f("ck_trip_journey_checkpoints_rule_4")),
    )
    op.create_index(
        "ix_trip_journey_checkpoints_trip_ver",
        "trip_journey_checkpoints",
        ["tenant_id", "trip_id", "trip_version"],
    )

    op.create_table(
        "trip_journey_helpers",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("role_label", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_journey_helpers_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "trip_id", "trip_version", "position", name="uq_trip_journey_helpers_order"),
        sa.CheckConstraint("position BETWEEN 0 AND 29", name=op.f("ck_trip_journey_helpers_rule_1")),
        sa.CheckConstraint(_label("name", 120), name=op.f("ck_trip_journey_helpers_rule_2")),
        sa.CheckConstraint(_label("role_label", 60), name=op.f("ck_trip_journey_helpers_rule_3")),
    )
    op.create_index(
        "ix_trip_journey_helpers_trip_ver",
        "trip_journey_helpers",
        ["tenant_id", "trip_id", "trip_version"],
    )

    op.create_table(
        "trip_journey_marks",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("checkpoint_id", sa.String(128), nullable=False),
        sa.Column("person_kind", sa.Text(), nullable=False),
        sa.Column("person_ref_id", sa.String(128), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("recorded_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(
            ["checkpoint_id", "tenant_id"], ["trip_journey_checkpoints.id", "trip_journey_checkpoints.tenant_id"]
        ),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_trip_journey_marks_client"),
        sa.CheckConstraint("person_kind IN ('learner','staff','helper')", name=op.f("ck_trip_journey_marks_rule_1")),
        sa.CheckConstraint("status IN ('present','missing')", name=op.f("ck_trip_journey_marks_rule_2")),
        sa.CheckConstraint(_label("device_id", 128), name=op.f("ck_trip_journey_marks_rule_3")),
    )
    op.create_index(
        "ix_trip_journey_marks_checkpoint",
        "trip_journey_marks",
        ["tenant_id", "checkpoint_id", "recorded_at", "id"],
    )

    op.create_table(
        "trip_journey_clearances",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("checkpoint_id", sa.String(128), nullable=False),
        sa.Column("cleared_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("cleared_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("excepted_people", JSONB(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(
            ["checkpoint_id", "tenant_id"], ["trip_journey_checkpoints.id", "trip_journey_checkpoints.tenant_id"]
        ),
        sa.ForeignKeyConstraint(
            ["cleared_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_trip_journey_clearances_client"),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(excepted_people) = 'array' "
            "THEN jsonb_array_length(excepted_people) BETWEEN 0 AND 550 ELSE false END",
            name=op.f("ck_trip_journey_clearances_rule_1"),
        ),
        sa.CheckConstraint(
            "(jsonb_array_length(excepted_people) > 0) = (reason IS NOT NULL)",
            name=op.f("ck_trip_journey_clearances_rule_2"),
        ),
        sa.CheckConstraint(
            "reason IS NULL OR m87_valid_ciphertext(reason)",
            name=op.f("ck_trip_journey_clearances_reason_sealed"),
        ),
        sa.CheckConstraint(_label("device_id", 128), name=op.f("ck_trip_journey_clearances_rule_3")),
    )
    op.create_index(
        "ix_trip_journey_clearances_checkpoint",
        "trip_journey_clearances",
        ["tenant_id", "checkpoint_id", "cleared_at", "id"],
    )

    for table in (
        "trip_journey_checkpoints",
        "trip_journey_helpers",
        "trip_journey_marks",
        "trip_journey_clearances",
    ):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT, INSERT ON {table} TO nexus_app")

    op.execute("GRANT DELETE ON trip_journey_checkpoints, trip_journey_helpers TO nexus_app")

    for table in ("trip_journey_marks", "trip_journey_clearances"):
        op.execute(
            f"CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table} FOR EACH ROW EXECUTE "
            "FUNCTION m66_append_only()"
        )
        op.execute(
            f"CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table} FOR EACH STATEMENT EXECUTE "
            "FUNCTION m66_append_only()"
        )


def downgrade() -> None:
    op.drop_table("trip_journey_clearances")
    op.drop_table("trip_journey_marks")
    op.drop_table("trip_journey_helpers")
    op.drop_table("trip_journey_checkpoints")
