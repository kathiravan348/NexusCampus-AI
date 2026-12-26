"""M66 long-journey travel, institution driving rules and hired-bus SQLAlchemy mappings (NEX-835)."""

from datetime import date, datetime

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label


class InstitutionDrivingRule(Base):
    __tablename__ = "institution_driving_rules"
    __table_args__ = (
        sa.ForeignKeyConstraint(["institution_id", "tenant_id"], ["institutions.id", "institutions.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["verified_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.CheckConstraint("max_drive_minutes BETWEEN 30 AND 720", name="rule_1"),
        sa.CheckConstraint("min_break_minutes BETWEEN 5 AND 240", name="rule_2"),
        sa.CheckConstraint(
            "max_daily_drive_minutes BETWEEN 60 AND 1440 AND max_daily_drive_minutes >= max_drive_minutes",
            name="rule_3",
        ),
        sa.CheckConstraint(_label("source", 200), name="rule_4"),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True)
    institution_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    max_drive_minutes: Mapped[int] = mapped_column(sa.Integer())
    min_break_minutes: Mapped[int] = mapped_column(sa.Integer())
    max_daily_drive_minutes: Mapped[int] = mapped_column(sa.Integer())
    source: Mapped[str] = mapped_column(sa.Text())
    verified_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    verified_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class TripBusStop(Base):
    __tablename__ = "trip_bus_stops"
    __table_args__ = (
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
        sa.CheckConstraint("position BETWEEN 0 AND 49", name="rule_1"),
        sa.CheckConstraint("kind IN ('rest','meal','driver_change')", name="rule_2"),
        sa.CheckConstraint(_label("place", 100), name="rule_3"),
        sa.CheckConstraint("minutes BETWEEN 5 AND 480", name="rule_4"),
        sa.Index("ix_trip_bus_stops_trip_ver", "tenant_id", "trip_id", "trip_version"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    bus_id: Mapped[str] = mapped_column(sa.String(128))
    position: Mapped[int] = mapped_column(sa.Integer())
    kind: Mapped[str] = mapped_column(sa.Text())
    place: Mapped[str] = mapped_column(sa.Text())
    planned_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    minutes: Mapped[int] = mapped_column(sa.Integer())
    checkpoint_id: Mapped[str | None] = mapped_column(sa.String(128))


class TripBusDriver(Base):
    __tablename__ = "trip_bus_drivers"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(["bus_id", "tenant_id"], ["trip_buses.id", "trip_buses.tenant_id"]),
        sa.ForeignKeyConstraint(["staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "bus_id", "position", name="uq_trip_bus_drivers_order"),
        sa.CheckConstraint("position BETWEEN 0 AND 19", name="rule_1"),
        sa.CheckConstraint("role IN ('primary','relief')", name="rule_2"),
        sa.CheckConstraint("ends_at > starts_at", name="rule_3"),
        sa.Index("ix_trip_bus_drivers_trip_ver", "tenant_id", "trip_id", "trip_version"),
        sa.Index("ix_trip_bus_drivers_staff", "tenant_id", "staff_profile_id", "starts_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    bus_id: Mapped[str] = mapped_column(sa.String(128))
    position: Mapped[int] = mapped_column(sa.Integer())
    role: Mapped[str] = mapped_column(sa.Text())
    staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    starts_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    ends_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class TripHiredBus(Base):
    __tablename__ = "trip_hired_buses"
    __table_args__ = (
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
        sa.CheckConstraint(_label("company", 120), name="rule_1"),
        sa.CheckConstraint("plate COLLATE \"C\" ~ '^[A-Z0-9][A-Z0-9 -]{1,14}$'", name="rule_2"),
        sa.CheckConstraint("seats BETWEEN 1 AND 200", name="rule_3"),
        sa.CheckConstraint("m87_valid_ciphertext(driver_name)", name="driver_name_sealed"),
        sa.CheckConstraint("m87_valid_ciphertext(driver_phone)", name="driver_phone_sealed"),
        sa.Index("ix_trip_hired_buses_trip_ver", "tenant_id", "trip_id", "trip_version"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    bus_id: Mapped[str] = mapped_column(sa.String(128))
    company: Mapped[str] = mapped_column(sa.Text())
    plate: Mapped[str] = mapped_column(sa.Text())
    seats: Mapped[int] = mapped_column(sa.Integer())
    driver_name: Mapped[str] = mapped_column(sa.Text())
    driver_phone: Mapped[str] = mapped_column(sa.Text())
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))


class TripBusPaper(Base):
    __tablename__ = "trip_bus_papers"
    __table_args__ = (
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
            name="rule_1",
        ),
        sa.CheckConstraint("last4 ~ '^[A-Za-z0-9]{4}$'", name="rule_2"),
        sa.Index("ix_trip_bus_papers_trip_ver", "tenant_id", "trip_id", "trip_version"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    bus_id: Mapped[str] = mapped_column(sa.String(128))
    kind: Mapped[str] = mapped_column(sa.Text())
    last4: Mapped[str] = mapped_column(sa.String(4))
    valid_until: Mapped[date] = mapped_column(sa.Date())
    checked_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    checked_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
