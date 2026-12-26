"""M66 trip buses, small groups, append-only placements and student bus leader mappings."""

from datetime import datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label


class TripBus(Base):
    __tablename__ = "trip_buses"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(["vehicle_id", "tenant_id"], ["vehicles.id", "vehicles.tenant_id"]),
        sa.ForeignKeyConstraint(["student_leader_learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_buses_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "trip_id", "trip_version", "position", name="uq_trip_buses_order"),
        sa.CheckConstraint("position BETWEEN 0 AND 19", name="rule_1"),
        sa.CheckConstraint(_label("label", 80), name="rule_2"),
        sa.CheckConstraint("seats BETWEEN 1 AND 200", name="rule_3"),
        sa.CheckConstraint("(student_leader_learner_id IS NULL) = (student_leader_min_age IS NULL)", name="rule_4"),
        sa.CheckConstraint("student_leader_min_age IS NULL OR student_leader_min_age BETWEEN 1 AND 99", name="rule_5"),
        sa.CheckConstraint("NOT student_leader_active OR student_leader_learner_id IS NOT NULL", name="rule_6"),
        sa.CheckConstraint(r"school_phone IS NULL OR school_phone ~ '^\+[1-9][0-9]{6,14}$'", name="rule_7"),
        sa.CheckConstraint("NOT (is_hired AND vehicle_id IS NOT NULL)", name="rule_8"),
        sa.Index("ix_trip_buses_trip_ver", "tenant_id", "trip_id", "trip_version"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    position: Mapped[int] = mapped_column(sa.Integer())
    label: Mapped[str] = mapped_column(sa.Text())
    seats: Mapped[int] = mapped_column(sa.Integer())
    vehicle_id: Mapped[str | None] = mapped_column(sa.String(128))
    student_leader_learner_id: Mapped[str | None] = mapped_column(sa.String(128))
    student_leader_min_age: Mapped[int | None] = mapped_column(sa.Integer())
    student_leader_active: Mapped[bool] = mapped_column(sa.Boolean(), server_default=sa.false())
    is_hired: Mapped[bool] = mapped_column(sa.Boolean(), server_default=sa.false())
    school_phone: Mapped[str | None] = mapped_column(sa.String(20))


class TripGroup(Base):
    __tablename__ = "trip_groups"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(["bus_id", "tenant_id"], ["trip_buses.id", "trip_buses.tenant_id"]),
        sa.ForeignKeyConstraint(["staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_groups_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "trip_id", "trip_version", "position", name="uq_trip_groups_order"),
        sa.CheckConstraint("position BETWEEN 0 AND 49", name="rule_1"),
        sa.CheckConstraint(_label("label", 80), name="rule_2"),
        sa.Index("ix_trip_groups_trip_ver", "tenant_id", "trip_id", "trip_version"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    bus_id: Mapped[str] = mapped_column(sa.String(128))
    position: Mapped[int] = mapped_column(sa.Integer())
    label: Mapped[str] = mapped_column(sa.Text())
    staff_profile_id: Mapped[str] = mapped_column(sa.String(128))


class TripPlacement(Base):
    __tablename__ = "trip_placements"
    __table_args__ = (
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
        sa.CheckConstraint("person_kind IN ('learner','staff','helper')", name="rule_1"),
        sa.CheckConstraint("person_kind <> 'learner' OR group_id IS NOT NULL", name="rule_2"),
        sa.Index("ix_trip_placements_trip_ver", "tenant_id", "trip_id", "trip_version", "effective_at", "id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    person_kind: Mapped[str] = mapped_column(sa.Text())
    person_ref_id: Mapped[str] = mapped_column(sa.String(128))
    bus_id: Mapped[str] = mapped_column(sa.String(128))
    group_id: Mapped[str | None] = mapped_column(sa.String(128))
    effective_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))


class TripStudentLeaderMark(Base):
    __tablename__ = "trip_student_leader_marks"
    __table_args__ = (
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
        sa.CheckConstraint("event IN ('boarded','got_off')", name="rule_1"),
        sa.Index("ix_trip_student_leader_marks_bus", "tenant_id", "bus_id", "checkpoint_id", "recorded_at", "id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    bus_id: Mapped[str] = mapped_column(sa.String(128))
    checkpoint_id: Mapped[str] = mapped_column(sa.String(128))
    leader_learner_id: Mapped[str] = mapped_column(sa.String(128))
    rider_learner_id: Mapped[str] = mapped_column(sa.String(128))
    event: Mapped[str] = mapped_column(sa.Text())
    recorded_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
