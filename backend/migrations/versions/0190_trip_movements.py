"""M66 trip movements and missing-learner cases (NEX-834)."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0190_trip_movements"
down_revision: str | None = "0189_trip_stays"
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
        "trip_movement_settings",
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True, nullable=False),
        sa.Column("trip_id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("missing_alert_minutes", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by_staff_profile_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["updated_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.CheckConstraint("missing_alert_minutes BETWEEN 5 AND 120", name=op.f("ck_trip_movement_settings_rule_1")),
    )

    op.create_table(
        "trip_movements",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("checkpoint_id", sa.String(128), nullable=False),
        sa.Column("person_kind", sa.Text(), nullable=False),
        sa.Column("person_ref_id", sa.String(128), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("collector_kind", sa.Text(), nullable=True),
        sa.Column("collector_ref_id", sa.String(128), nullable=True),
        sa.Column("verification", sa.Text(), nullable=True),
        sa.Column("accompanying_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("recorded_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(128), nullable=True),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(
            ["checkpoint_id", "tenant_id"],
            ["trip_journey_checkpoints.id", "trip_journey_checkpoints.tenant_id"],
        ),
        sa.ForeignKeyConstraint(
            ["accompanying_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_movements_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_trip_movements_client"),
        sa.CheckConstraint("person_kind IN ('learner','staff','helper')", name=op.f("ck_trip_movements_rule_1")),
        sa.CheckConstraint(
            "kind IN ('not_travelling','joined','handed_over','hospital','returned')",
            name=op.f("ck_trip_movements_rule_2"),
        ),
        sa.CheckConstraint(
            "collector_kind IS NULL OR collector_kind IN ('guardian','authorised_person','self')",
            name=op.f("ck_trip_movements_rule_3"),
        ),
        sa.CheckConstraint(
            "verification IS NULL OR verification IN ('photo_id','password','known_to_staff','pin','self_confirmed')",
            name=op.f("ck_trip_movements_rule_4"),
        ),
        sa.CheckConstraint(
            "(kind = 'handed_over') = (collector_kind IS NOT NULL AND verification IS NOT NULL)",
            name=op.f("ck_trip_movements_rule_5"),
        ),
        sa.CheckConstraint(
            "kind <> 'handed_over' OR (person_kind = 'learner' "
            "AND ((collector_kind IN ('guardian','authorised_person')) = (collector_ref_id IS NOT NULL)) "
            "AND ((collector_kind = 'self') = (verification = 'self_confirmed')))",
            name=op.f("ck_trip_movements_rule_6"),
        ),
        sa.CheckConstraint(
            "kind = 'handed_over' OR collector_ref_id IS NULL",
            name=op.f("ck_trip_movements_rule_7"),
        ),
        sa.CheckConstraint(
            "(kind = 'hospital') = (accompanying_staff_profile_id IS NOT NULL)",
            name=op.f("ck_trip_movements_rule_8"),
        ),
        sa.CheckConstraint(
            "kind <> 'hospital' OR person_kind = 'learner'",
            name=op.f("ck_trip_movements_rule_9"),
        ),
        sa.CheckConstraint(
            f"device_id IS NULL OR {_label('device_id', 128)}",
            name=op.f("ck_trip_movements_rule_10"),
        ),
    )
    op.create_index(
        "ix_trip_movements_trip_ver",
        "trip_movements",
        ["tenant_id", "trip_id", "trip_version", "recorded_at", "id"],
    )

    op.create_table(
        "trip_missing_cases",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("checkpoint_id", sa.String(128), nullable=False),
        sa.Column("person_kind", sa.Text(), nullable=False),
        sa.Column("person_ref_id", sa.String(128), nullable=False),
        sa.Column("opened_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("opened_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("last_confirmed_checkpoint_id", sa.String(128), nullable=True),
        sa.Column("last_confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_confirmed_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(128), nullable=True),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(
            ["checkpoint_id", "tenant_id"],
            ["trip_journey_checkpoints.id", "trip_journey_checkpoints.tenant_id"],
        ),
        sa.ForeignKeyConstraint(
            ["last_confirmed_checkpoint_id", "tenant_id"],
            ["trip_journey_checkpoints.id", "trip_journey_checkpoints.tenant_id"],
        ),
        sa.ForeignKeyConstraint(
            ["opened_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.ForeignKeyConstraint(
            ["last_confirmed_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_missing_cases_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_trip_missing_cases_client"),
        sa.CheckConstraint("person_kind IN ('learner','staff','helper')", name=op.f("ck_trip_missing_cases_rule_1")),
        sa.CheckConstraint(
            "(last_confirmed_checkpoint_id IS NULL) = (last_confirmed_at IS NULL)",
            name=op.f("ck_trip_missing_cases_rule_2"),
        ),
        sa.CheckConstraint(
            f"device_id IS NULL OR {_label('device_id', 128)}",
            name=op.f("ck_trip_missing_cases_rule_3"),
        ),
    )
    op.create_index(
        "ix_trip_missing_cases_trip_ver",
        "trip_missing_cases",
        ["tenant_id", "trip_id", "trip_version", "opened_at", "id"],
    )

    op.create_table(
        "trip_missing_case_actions",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("case_id", sa.String(128), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("actor_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("checkpoint_id", sa.String(128), nullable=True),
        sa.Column("emergency_event_id", sa.String(128), nullable=True),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(128), nullable=True),
        sa.ForeignKeyConstraint(["case_id", "tenant_id"], ["trip_missing_cases.id", "trip_missing_cases.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["actor_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.ForeignKeyConstraint(
            ["checkpoint_id", "tenant_id"],
            ["trip_journey_checkpoints.id", "trip_journey_checkpoints.tenant_id"],
        ),
        sa.ForeignKeyConstraint(
            ["emergency_event_id", "tenant_id"],
            ["emergency_events.id", "emergency_events.tenant_id"],
        ),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_trip_missing_actions_client"),
        sa.CheckConstraint(
            "kind IN ('family_call_claimed','family_call_made','emergency_linked','closed_found','closed_emergency')",
            name=op.f("ck_trip_missing_case_actions_rule_1"),
        ),
        sa.CheckConstraint(
            "(kind = 'closed_found') = (checkpoint_id IS NOT NULL)",
            name=op.f("ck_trip_missing_case_actions_rule_2"),
        ),
        sa.CheckConstraint(
            "(kind IN ('emergency_linked','closed_emergency')) = (emergency_event_id IS NOT NULL)",
            name=op.f("ck_trip_missing_case_actions_rule_3"),
        ),
        sa.CheckConstraint(
            f"device_id IS NULL OR {_label('device_id', 128)}",
            name=op.f("ck_trip_missing_case_actions_rule_4"),
        ),
    )
    op.create_index(
        "ix_trip_missing_case_actions_case",
        "trip_missing_case_actions",
        ["tenant_id", "case_id", "at", "id"],
    )

    for table in ("trip_movement_settings", "trip_movements", "trip_missing_cases", "trip_missing_case_actions"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_policy ON {table} FOR ALL "
            f"USING (tenant_id = current_setting('app.tenant_id', true)) "
            f"WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )

    for table in ("trip_movements", "trip_missing_cases", "trip_missing_case_actions"):
        op.execute(
            f"CREATE TRIGGER {table}_append_only "
            f"BEFORE UPDATE OR DELETE ON {table} "
            f"FOR EACH ROW EXECUTE FUNCTION m66_append_only()"
        )
        op.execute(
            f"CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table} "
            f"FOR EACH STATEMENT EXECUTE FUNCTION m66_append_only()"
        )

    op.execute("GRANT SELECT, INSERT, UPDATE ON trip_movement_settings TO nexus_app")
    op.execute("GRANT SELECT, INSERT ON trip_movements, trip_missing_cases, trip_missing_case_actions TO nexus_app")


def downgrade() -> None:
    for table in ("trip_missing_case_actions", "trip_missing_cases", "trip_movements"):
        op.execute(f"DROP TRIGGER IF EXISTS {table}_no_truncate ON {table}")
        op.execute(f"DROP TRIGGER IF EXISTS {table}_append_only ON {table}")
    op.drop_table("trip_missing_case_actions")
    op.drop_table("trip_missing_cases")
    op.drop_table("trip_movements")
    op.drop_table("trip_movement_settings")
