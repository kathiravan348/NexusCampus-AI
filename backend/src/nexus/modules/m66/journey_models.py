"""M66 journey attendance checkpoint mappings."""

from datetime import date, datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label

STAY_KINDS = ("night_check", "morning_check")


class TripJourneyCheckpoint(Base):
    __tablename__ = "trip_journey_checkpoints"
    __table_args__ = (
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
        sa.UniqueConstraint(
            "tenant_id", "trip_id", "trip_version", "kind", "stay_night", name="uq_trip_journey_checkpoints_stay"
        ),
        sa.CheckConstraint("position BETWEEN 0 AND 199", name="rule_1"),
        sa.CheckConstraint(
            "kind IN ('departure','bus','stop','activity','return','night_check','morning_check')", name="rule_2"
        ),
        sa.CheckConstraint(_label("name", 100), name="rule_3"),
        sa.CheckConstraint(_label("place", 100), name="rule_4"),
        sa.CheckConstraint("(kind IN ('night_check','morning_check')) = (stay_night IS NOT NULL)", name="rule_5"),
        sa.Index("ix_trip_journey_checkpoints_trip_ver", "tenant_id", "trip_id", "trip_version"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    position: Mapped[int] = mapped_column(sa.Integer())
    kind: Mapped[str] = mapped_column(sa.Text())
    name: Mapped[str] = mapped_column(sa.Text())
    place: Mapped[str] = mapped_column(sa.Text())
    planned_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    stay_night: Mapped[date | None] = mapped_column(sa.Date())
    created_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class TripJourneyHelper(Base):
    __tablename__ = "trip_journey_helpers"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_journey_helpers_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "trip_id", "trip_version", "position", name="uq_trip_journey_helpers_order"),
        sa.CheckConstraint("position BETWEEN 0 AND 29", name="rule_1"),
        sa.CheckConstraint(_label("name", 120), name="rule_2"),
        sa.CheckConstraint(_label("role_label", 60), name="rule_3"),
        sa.Index("ix_trip_journey_helpers_trip_ver", "tenant_id", "trip_id", "trip_version"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    position: Mapped[int] = mapped_column(sa.Integer())
    name: Mapped[str] = mapped_column(sa.Text())
    role_label: Mapped[str] = mapped_column(sa.Text())


class TripJourneyMark(Base):
    __tablename__ = "trip_journey_marks"
    __table_args__ = (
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
        sa.ForeignKeyConstraint(
            ["bus_id", "tenant_id"], ["trip_buses.id", "trip_buses.tenant_id"], name="fk_trip_journey_marks_bus"
        ),
        sa.ForeignKeyConstraint(
            ["group_id", "tenant_id"], ["trip_groups.id", "trip_groups.tenant_id"], name="fk_trip_journey_marks_group"
        ),
        sa.ForeignKeyConstraint(
            ["student_leader_mark_id", "tenant_id"],
            ["trip_student_leader_marks.id", "trip_student_leader_marks.tenant_id"],
            name="fk_trip_journey_marks_sl_mark",
        ),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_trip_journey_marks_client"),
        sa.UniqueConstraint("tenant_id", "student_leader_mark_id", name="uq_trip_journey_marks_sl_mark"),
        sa.CheckConstraint("person_kind IN ('learner','staff','helper')", name="rule_1"),
        sa.CheckConstraint("status IN ('present','missing')", name="rule_2"),
        sa.CheckConstraint(_label("device_id", 128), name="rule_3"),
        sa.Index("ix_trip_journey_marks_checkpoint", "tenant_id", "checkpoint_id", "recorded_at", "id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    checkpoint_id: Mapped[str] = mapped_column(sa.String(128))
    person_kind: Mapped[str] = mapped_column(sa.Text())
    person_ref_id: Mapped[str] = mapped_column(sa.String(128))
    status: Mapped[str] = mapped_column(sa.Text())
    recorded_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str] = mapped_column(sa.String(128))
    bus_id: Mapped[str | None] = mapped_column(sa.String(128))
    group_id: Mapped[str | None] = mapped_column(sa.String(128))
    student_leader_mark_id: Mapped[str | None] = mapped_column(sa.String(128))


class TripJourneyClearance(Base):
    __tablename__ = "trip_journey_clearances"
    __table_args__ = (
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
            name="rule_1",
        ),
        sa.CheckConstraint("(jsonb_array_length(excepted_people) > 0) = (reason IS NOT NULL)", name="rule_2"),
        sa.CheckConstraint("reason IS NULL OR m87_valid_ciphertext(reason)", name="reason_sealed"),
        sa.CheckConstraint(_label("device_id", 128), name="rule_3"),
        sa.Index("ix_trip_journey_clearances_checkpoint", "tenant_id", "checkpoint_id", "cleared_at", "id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    checkpoint_id: Mapped[str] = mapped_column(sa.String(128))
    cleared_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    cleared_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    excepted_people: Mapped[list[dict[str, str]]] = mapped_column(JSONB())
    reason: Mapped[str | None] = mapped_column(sa.Text())
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str] = mapped_column(sa.String(128))
