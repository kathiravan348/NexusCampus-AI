"""M66 overnight stay rooms, append-only room placements and night duty mappings (NEX-833)."""

from datetime import date, datetime

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label


class TripStayRoom(Base):
    __tablename__ = "trip_stay_rooms"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_stay_rooms_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "trip_id", "trip_version", "position", name="uq_trip_stay_rooms_order"),
        sa.CheckConstraint("position BETWEEN 0 AND 99", name="rule_1"),
        sa.CheckConstraint(_label("stay_place", 100), name="rule_2"),
        sa.CheckConstraint(_label("label", 60), name="rule_3"),
        sa.CheckConstraint("beds BETWEEN 1 AND 30", name="rule_4"),
        sa.CheckConstraint("occupant_kind IN ('learner','staff')", name="rule_5"),
        sa.Index("ix_trip_stay_rooms_trip_ver", "tenant_id", "trip_id", "trip_version"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    position: Mapped[int] = mapped_column(sa.Integer())
    stay_place: Mapped[str] = mapped_column(sa.Text())
    label: Mapped[str] = mapped_column(sa.Text())
    beds: Mapped[int] = mapped_column(sa.Integer())
    occupant_kind: Mapped[str] = mapped_column(sa.Text())


class TripRoomPlacement(Base):
    __tablename__ = "trip_room_placements"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(["room_id", "tenant_id"], ["trip_stay_rooms.id", "trip_stay_rooms.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.CheckConstraint("person_kind IN ('learner','staff','helper')", name="rule_1"),
        sa.CheckConstraint(
            "change_reason IS NULL OR change_reason IN "
            "('rebalance','supervision','maintenance','family_request','other')",
            name="rule_2",
        ),
        sa.Index(
            "ix_trip_room_placements_trip_ver",
            "tenant_id",
            "trip_id",
            "trip_version",
            "from_night",
            "recorded_at",
            "id",
        ),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    person_kind: Mapped[str] = mapped_column(sa.Text())
    person_ref_id: Mapped[str] = mapped_column(sa.String(128))
    room_id: Mapped[str] = mapped_column(sa.String(128))
    from_night: Mapped[date] = mapped_column(sa.Date())
    change_reason: Mapped[str | None] = mapped_column(sa.Text())
    recorded_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))


class TripNightDuty(Base):
    __tablename__ = "trip_night_duties"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(["staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint(
            "tenant_id", "trip_id", "trip_version", "night", "staff_profile_id", name="uq_trip_night_duties_staff"
        ),
        sa.CheckConstraint("position BETWEEN 0 AND 19", name="rule_1"),
        sa.Index("ix_trip_night_duties_trip_ver_night", "tenant_id", "trip_id", "trip_version", "night"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    night: Mapped[date] = mapped_column(sa.Date())
    position: Mapped[int] = mapped_column(sa.Integer())
    staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
