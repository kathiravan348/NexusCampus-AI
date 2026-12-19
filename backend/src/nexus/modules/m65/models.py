"""M65 sports mappings."""

from datetime import date, datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label


class SportTeam(Base):
    __tablename__ = "sport_teams"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_sport_teams_ref_tenant"),
        sa.CheckConstraint(_label("sport", 40), name="rule_1"),
        sa.CheckConstraint(_label("name", 200), name="rule_2"),
        sa.CheckConstraint(_label("age_group", 20), name="rule_3"),
        sa.CheckConstraint("gender IN ('boys','girls','mixed','open')", name="rule_4"),
        sa.Index("ix_sport_teams_tenant_name", "tenant_id", "name"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    sport: Mapped[str] = mapped_column(sa.Text())
    name: Mapped[str] = mapped_column(sa.Text())
    age_group: Mapped[str | None] = mapped_column(sa.Text())
    gender: Mapped[str] = mapped_column(sa.Text())
    active: Mapped[bool] = mapped_column(sa.Boolean())


class SportTeamCoach(Base):
    __tablename__ = "sport_team_coaches"
    __table_args__ = (
        sa.ForeignKeyConstraint(["team_id", "tenant_id"], ["sport_teams.id", "sport_teams.tenant_id"]),
        sa.ForeignKeyConstraint(["staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "team_id", "staff_profile_id", name="uq_sport_team_coaches_member"),
        sa.CheckConstraint("position BETWEEN 0 AND 3", name="rule_1"),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True)
    team_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    position: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    staff_profile_id: Mapped[str] = mapped_column(sa.String(128))


class SportTeamSquad(Base):
    __tablename__ = "sport_team_squad"
    __table_args__ = (
        sa.ForeignKeyConstraint(["team_id", "tenant_id"], ["sport_teams.id", "sport_teams.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "team_id", "learner_id", name="uq_sport_team_squad_member"),
        sa.CheckConstraint("position BETWEEN 0 AND 59", name="rule_1"),
        sa.CheckConstraint(_label("squad_position", 30), name="rule_2"),
        sa.Index("ix_sport_team_squad_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index(
            "uq_sport_team_squad_captain", "tenant_id", "team_id", unique=True, postgresql_where=sa.text("captain")
        ),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True)
    team_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    position: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    squad_position: Mapped[str | None] = mapped_column(sa.Text())
    captain: Mapped[bool] = mapped_column(sa.Boolean())


class SportFixture(Base):
    __tablename__ = "sport_fixtures"
    __table_args__ = (
        sa.ForeignKeyConstraint(["team_id", "tenant_id"], ["sport_teams.id", "sport_teams.tenant_id"]),
        sa.ForeignKeyConstraint(["house_id", "tenant_id"], ["houses.id", "houses.tenant_id"]),
        sa.ForeignKeyConstraint(["event_id", "tenant_id"], ["campus_events.id", "campus_events.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_sport_fixtures_ref_tenant"),
        sa.CheckConstraint("opponent_kind IN ('school','house','club')", name="rule_1"),
        sa.CheckConstraint(_label("opponent_name", 200), name="rule_2"),
        sa.CheckConstraint("(opponent_kind = 'house') = (house_id IS NOT NULL)", name="rule_3"),
        sa.CheckConstraint(_label("venue", 100), name="rule_4"),
        sa.CheckConstraint("home_away IN ('home','away','neutral')", name="rule_5"),
        sa.CheckConstraint("status IN ('scheduled','played','cancelled','postponed')", name="rule_6"),
        sa.CheckConstraint("our_score BETWEEN 0 AND 999", name="rule_7"),
        sa.CheckConstraint("their_score BETWEEN 0 AND 999", name="rule_8"),
        sa.CheckConstraint("(status = 'played') = (our_score IS NOT NULL)", name="rule_9"),
        sa.CheckConstraint("(status = 'played') = (their_score IS NOT NULL)", name="rule_10"),
        sa.CheckConstraint("(status = 'played') = (outcome IS NOT NULL)", name="rule_11"),
        sa.CheckConstraint(
            "outcome = CASE WHEN our_score > their_score THEN 'win' "
            "WHEN our_score < their_score THEN 'loss' ELSE 'draw' END",
            name="rule_12",
        ),
        sa.CheckConstraint("updated_at >= created_at", name="rule_13"),
        sa.Index("ix_sport_fixtures_tenant_starts_at", "tenant_id", "starts_at"),
        sa.Index("ix_sport_fixtures_tenant_team_id", "tenant_id", "team_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    team_id: Mapped[str] = mapped_column(sa.String(128))
    opponent_kind: Mapped[str] = mapped_column(sa.Text())
    opponent_name: Mapped[str] = mapped_column(sa.Text())
    house_id: Mapped[str | None] = mapped_column(sa.String(128))
    starts_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    venue: Mapped[str] = mapped_column(sa.Text())
    home_away: Mapped[str] = mapped_column(sa.Text())
    event_id: Mapped[str | None] = mapped_column(sa.String(128))
    status: Mapped[str] = mapped_column(sa.Text())
    our_score: Mapped[int | None] = mapped_column(sa.Integer())
    their_score: Mapped[int | None] = mapped_column(sa.Integer())
    outcome: Mapped[str | None] = mapped_column(sa.Text())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class MatchContribution(Base):
    __tablename__ = "match_contributions"
    __table_args__ = (
        sa.ForeignKeyConstraint(["fixture_id", "tenant_id"], ["sport_fixtures.id", "sport_fixtures.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_match_contributions_ref_tenant"),
        sa.CheckConstraint("kind IN ('goal','point','assist','wicket','run','award','other')", name="rule_1"),
        sa.CheckConstraint("value BETWEEN 1 AND 500", name="rule_2"),
        sa.CheckConstraint("minute BETWEEN 0 AND 200", name="rule_3"),
        sa.Index("ix_match_contributions_tenant_fixture_id", "tenant_id", "fixture_id"),
        sa.Index("ix_match_contributions_tenant_learner_id", "tenant_id", "learner_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    fixture_id: Mapped[str] = mapped_column(sa.String(128))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    kind: Mapped[str] = mapped_column(sa.Text())
    value: Mapped[int] = mapped_column(sa.Integer())
    minute: Mapped[int | None] = mapped_column(sa.Integer())


class TrainingSession(Base):
    __tablename__ = "training_sessions"
    __table_args__ = (
        sa.ForeignKeyConstraint(["team_id", "tenant_id"], ["sport_teams.id", "sport_teams.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["coach_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_training_sessions_ref_tenant"),
        sa.CheckConstraint("duration_minutes BETWEEN 15 AND 300", name="rule_1"),
        sa.CheckConstraint(_label("focus", 200), name="rule_2"),
        sa.Index("ix_training_sessions_tenant_starts_at", "tenant_id", "starts_at"),
        sa.Index("ix_training_sessions_tenant_team_id", "tenant_id", "team_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    team_id: Mapped[str] = mapped_column(sa.String(128))
    starts_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    duration_minutes: Mapped[int] = mapped_column(sa.Integer())
    focus: Mapped[str] = mapped_column(sa.Text())
    coach_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))


class TrainingAttendance(Base):
    __tablename__ = "training_attendance"
    __table_args__ = (
        sa.ForeignKeyConstraint(["session_id", "tenant_id"], ["training_sessions.id", "training_sessions.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_training_attendance_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_training_attendance_client"),
        sa.CheckConstraint("status IN ('present','absent','excused','injured')", name="rule_1"),
        sa.Index("ix_training_attendance_tenant_session_id", "tenant_id", "session_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    session_id: Mapped[str] = mapped_column(sa.String(128))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    status: Mapped[str] = mapped_column(sa.Text())
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(128))
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class FitnessRecord(Base):
    __tablename__ = "fitness_records"
    __table_args__ = (
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_fitness_records_ref_tenant"),
        sa.CheckConstraint("m87_valid_ciphertext(test_name)", name="rule_1"),
        sa.CheckConstraint("m87_valid_ciphertext(value)", name="rule_2"),
        sa.CheckConstraint("notes IS NULL OR m87_valid_ciphertext(notes)", name="rule_3"),
        sa.CheckConstraint("unit IN ('seconds','metres','count','kg','cm','level')", name="rule_4"),
        sa.Index("ix_fitness_records_tenant_learner_id_tested_on", "tenant_id", "learner_id", "tested_on"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    test_name: Mapped[str] = mapped_column(sa.Text())
    value: Mapped[str] = mapped_column(sa.Text())
    unit: Mapped[str] = mapped_column(sa.Text())
    tested_on: Mapped[date] = mapped_column(sa.Date())
    notes: Mapped[str | None] = mapped_column(sa.Text())
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
