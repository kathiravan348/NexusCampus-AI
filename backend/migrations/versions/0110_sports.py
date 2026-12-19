"""M65 sports and append-only training marks."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0110_sports"
down_revision: str | None = "0109_activities"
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
        "sport_teams",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("sport", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("age_group", sa.Text(), nullable=True),
        sa.Column("gender", sa.Text(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_sport_teams_ref_tenant"),
        sa.CheckConstraint(_label("sport", 40), name=op.f("ck_sport_teams_rule_1")),
        sa.CheckConstraint(_label("name", 200), name=op.f("ck_sport_teams_rule_2")),
        sa.CheckConstraint(_label("age_group", 20), name=op.f("ck_sport_teams_rule_3")),
        sa.CheckConstraint("gender IN ('boys','girls','mixed','open')", name=op.f("ck_sport_teams_rule_4")),
    )
    op.create_index("ix_sport_teams_tenant_name", "sport_teams", ["tenant_id", "name"])
    op.create_table(
        "sport_team_coaches",
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True, nullable=False),
        sa.Column("team_id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("position", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("staff_profile_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["team_id", "tenant_id"], ["sport_teams.id", "sport_teams.tenant_id"]),
        sa.ForeignKeyConstraint(["staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "team_id", "staff_profile_id", name="uq_sport_team_coaches_member"),
        sa.CheckConstraint("position BETWEEN 0 AND 3", name=op.f("ck_sport_team_coaches_rule_1")),
    )
    op.create_table(
        "sport_team_squad",
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True, nullable=False),
        sa.Column("team_id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("position", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("squad_position", sa.Text(), nullable=True),
        sa.Column("captain", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(["team_id", "tenant_id"], ["sport_teams.id", "sport_teams.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "team_id", "learner_id", name="uq_sport_team_squad_member"),
        sa.CheckConstraint("position BETWEEN 0 AND 59", name=op.f("ck_sport_team_squad_rule_1")),
        sa.CheckConstraint(_label("squad_position", 30), name=op.f("ck_sport_team_squad_rule_2")),
    )
    op.create_index("ix_sport_team_squad_tenant_learner_id", "sport_team_squad", ["tenant_id", "learner_id"])
    op.create_index(
        "uq_sport_team_squad_captain",
        "sport_team_squad",
        ["tenant_id", "team_id"],
        unique=True,
        postgresql_where=sa.text("captain"),
    )
    op.create_table(
        "sport_fixtures",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("team_id", sa.String(128), nullable=False),
        sa.Column("opponent_kind", sa.Text(), nullable=False),
        sa.Column("opponent_name", sa.Text(), nullable=False),
        sa.Column("house_id", sa.String(128), nullable=True),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("venue", sa.Text(), nullable=False),
        sa.Column("home_away", sa.Text(), nullable=False),
        sa.Column("event_id", sa.String(128), nullable=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("our_score", sa.Integer(), nullable=True),
        sa.Column("their_score", sa.Integer(), nullable=True),
        sa.Column("outcome", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["team_id", "tenant_id"], ["sport_teams.id", "sport_teams.tenant_id"]),
        sa.ForeignKeyConstraint(["house_id", "tenant_id"], ["houses.id", "houses.tenant_id"]),
        sa.ForeignKeyConstraint(["event_id", "tenant_id"], ["campus_events.id", "campus_events.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_sport_fixtures_ref_tenant"),
        sa.CheckConstraint("opponent_kind IN ('school','house','club')", name=op.f("ck_sport_fixtures_rule_1")),
        sa.CheckConstraint(_label("opponent_name", 200), name=op.f("ck_sport_fixtures_rule_2")),
        sa.CheckConstraint("(opponent_kind = 'house') = (house_id IS NOT NULL)", name=op.f("ck_sport_fixtures_rule_3")),
        sa.CheckConstraint(_label("venue", 100), name=op.f("ck_sport_fixtures_rule_4")),
        sa.CheckConstraint("home_away IN ('home','away','neutral')", name=op.f("ck_sport_fixtures_rule_5")),
        sa.CheckConstraint(
            "status IN ('scheduled','played','cancelled','postponed')", name=op.f("ck_sport_fixtures_rule_6")
        ),
        sa.CheckConstraint("our_score BETWEEN 0 AND 999", name=op.f("ck_sport_fixtures_rule_7")),
        sa.CheckConstraint("their_score BETWEEN 0 AND 999", name=op.f("ck_sport_fixtures_rule_8")),
        sa.CheckConstraint("(status = 'played') = (our_score IS NOT NULL)", name=op.f("ck_sport_fixtures_rule_9")),
        sa.CheckConstraint("(status = 'played') = (their_score IS NOT NULL)", name=op.f("ck_sport_fixtures_rule_10")),
        sa.CheckConstraint("(status = 'played') = (outcome IS NOT NULL)", name=op.f("ck_sport_fixtures_rule_11")),
        sa.CheckConstraint(
            "outcome = CASE WHEN our_score > their_score THEN 'win' "
            "WHEN our_score < their_score THEN 'loss' ELSE 'draw' END",
            name=op.f("ck_sport_fixtures_rule_12"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_sport_fixtures_rule_13")),
    )
    op.create_index("ix_sport_fixtures_tenant_starts_at", "sport_fixtures", ["tenant_id", "starts_at"])
    op.create_index("ix_sport_fixtures_tenant_team_id", "sport_fixtures", ["tenant_id", "team_id"])
    op.create_table(
        "match_contributions",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("fixture_id", sa.String(128), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("value", sa.Integer(), nullable=False),
        sa.Column("minute", sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(["fixture_id", "tenant_id"], ["sport_fixtures.id", "sport_fixtures.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_match_contributions_ref_tenant"),
        sa.CheckConstraint(
            "kind IN ('goal','point','assist','wicket','run','award','other')",
            name=op.f("ck_match_contributions_rule_1"),
        ),
        sa.CheckConstraint("value BETWEEN 1 AND 500", name=op.f("ck_match_contributions_rule_2")),
        sa.CheckConstraint("minute BETWEEN 0 AND 200", name=op.f("ck_match_contributions_rule_3")),
    )
    op.create_index("ix_match_contributions_tenant_fixture_id", "match_contributions", ["tenant_id", "fixture_id"])
    op.create_index("ix_match_contributions_tenant_learner_id", "match_contributions", ["tenant_id", "learner_id"])
    op.create_table(
        "training_sessions",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("team_id", sa.String(128), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("duration_minutes", sa.Integer(), nullable=False),
        sa.Column("focus", sa.Text(), nullable=False),
        sa.Column("coach_staff_profile_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["team_id", "tenant_id"], ["sport_teams.id", "sport_teams.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["coach_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_training_sessions_ref_tenant"),
        sa.CheckConstraint("duration_minutes BETWEEN 15 AND 300", name=op.f("ck_training_sessions_rule_1")),
        sa.CheckConstraint(_label("focus", 200), name=op.f("ck_training_sessions_rule_2")),
    )
    op.create_index("ix_training_sessions_tenant_starts_at", "training_sessions", ["tenant_id", "starts_at"])
    op.create_index("ix_training_sessions_tenant_team_id", "training_sessions", ["tenant_id", "team_id"])
    op.create_table(
        "training_attendance",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("session_id", sa.String(128), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(128), nullable=True),
        sa.Column("recorded_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["session_id", "tenant_id"], ["training_sessions.id", "training_sessions.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_training_attendance_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_training_attendance_client"),
        sa.CheckConstraint(
            "status IN ('present','absent','excused','injured')", name=op.f("ck_training_attendance_rule_1")
        ),
    )
    op.create_index("ix_training_attendance_tenant_session_id", "training_attendance", ["tenant_id", "session_id"])
    op.create_table(
        "fitness_records",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("test_name", sa.Text(), nullable=False),
        sa.Column("value", sa.Text(), nullable=False),
        sa.Column("unit", sa.Text(), nullable=False),
        sa.Column("tested_on", sa.Date(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("recorded_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_fitness_records_ref_tenant"),
        sa.CheckConstraint("m87_valid_ciphertext(test_name)", name=op.f("ck_fitness_records_rule_1")),
        sa.CheckConstraint("m87_valid_ciphertext(value)", name=op.f("ck_fitness_records_rule_2")),
        sa.CheckConstraint("notes IS NULL OR m87_valid_ciphertext(notes)", name=op.f("ck_fitness_records_rule_3")),
        sa.CheckConstraint(
            "unit IN ('seconds','metres','count','kg','cm','level')", name=op.f("ck_fitness_records_rule_4")
        ),
    )
    op.create_index(
        "ix_fitness_records_tenant_learner_id_tested_on", "fitness_records", ["tenant_id", "learner_id", "tested_on"]
    )
    for table in (
        "sport_teams",
        "sport_team_coaches",
        "sport_team_squad",
        "sport_fixtures",
        "match_contributions",
        "training_sessions",
        "training_attendance",
        "fitness_records",
    ):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT, INSERT ON {table} TO nexus_app")
    op.execute("GRANT UPDATE (sport, name, age_group, gender, active) ON sport_teams TO nexus_app")
    op.execute(
        "GRANT UPDATE (starts_at, venue, status, our_score, their_score, outcome, updated_at) "
        "ON sport_fixtures TO nexus_app"
    )
    op.execute("GRANT DELETE ON sport_team_coaches, sport_team_squad TO nexus_app")
    op.execute("""
        CREATE FUNCTION m65_append_only() RETURNS trigger LANGUAGE plpgsql SET search_path TO pg_catalog AS $$
        BEGIN
            RAISE EXCEPTION 'Record is append-only' USING ERRCODE = 'insufficient_privilege';
        END $$
    """)
    for table in ("match_contributions", "training_attendance"):
        op.execute(
            f"CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table} "
            "FOR EACH ROW EXECUTE FUNCTION m65_append_only()"
        )
        op.execute(
            f"CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table} "
            "FOR EACH STATEMENT EXECUTE FUNCTION m65_append_only()"
        )


def downgrade() -> None:
    op.drop_table("fitness_records")
    op.drop_table("training_attendance")
    op.drop_table("training_sessions")
    op.drop_table("match_contributions")
    op.drop_table("sport_fixtures")
    op.drop_table("sport_team_squad")
    op.drop_table("sport_team_coaches")
    op.drop_table("sport_teams")
    op.execute("DROP FUNCTION m65_append_only()")
