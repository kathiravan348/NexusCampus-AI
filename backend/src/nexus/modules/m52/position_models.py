"""Tracker credentials, immutable bus positions and per-event retention rules."""

from datetime import datetime

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base


class VehiclePosition(Base):
    __tablename__ = "vehicle_positions"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["transport_trips.id", "transport_trips.tenant_id"]),
        sa.ForeignKeyConstraint(["vehicle_id", "tenant_id"], ["vehicles.id", "vehicles.tenant_id"]),
        sa.CheckConstraint("latitude BETWEEN -90 AND 90", name="rule_1"),
        sa.CheckConstraint("longitude BETWEEN -180 AND 180", name="rule_2"),
        sa.CheckConstraint("speed_kph BETWEEN 0 AND 200", name="rule_3"),
        sa.Index("ix_vehicle_positions_tenant_trip_id_at", "tenant_id", "trip_id", "at"),
        sa.Index("ix_vehicle_positions_tenant_vehicle_id", "tenant_id", "vehicle_id"),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True)
    trip_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    vehicle_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), primary_key=True)
    latitude: Mapped[float] = mapped_column(sa.Double())
    longitude: Mapped[float] = mapped_column(sa.Double())
    speed_kph: Mapped[float | None] = mapped_column(sa.Double())
    source: Mapped[str] = mapped_column(sa.String(10), server_default="tracker")
    expires_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))


class VehicleTracker(Base):
    """The certificate of a tracker fitted to a vehicle (M80 gateway, D303). Its key is only on the tracker."""

    __tablename__ = "vehicle_trackers"
    __table_args__ = (
        sa.ForeignKeyConstraint(["vehicle_id", "tenant_id"], ["vehicles.id", "vehicles.tenant_id"]),
        sa.UniqueConstraint("certificate_fingerprint", name="uq_vehicle_trackers_fingerprint"),
        sa.CheckConstraint("certificate_fingerprint ~ '^[a-f0-9]{64}$'", name="fingerprint"),
        sa.CheckConstraint(
            "expires_at > issued_at AND expires_at <= issued_at + interval '400 days'", name="expires_at"
        ),
        sa.CheckConstraint("revoked_at >= issued_at", name="revoked_at"),
        sa.Index("ix_vehicle_trackers_tenant", "tenant_id", "vehicle_id"),
        sa.Index(
            "uq_vehicle_trackers_live",
            "vehicle_id",
            "source",
            unique=True,
            postgresql_where=sa.text("revoked_at IS NULL"),
        ),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    vehicle_id: Mapped[str] = mapped_column(sa.String(128))
    certificate_fingerprint: Mapped[str] = mapped_column(sa.String(64))
    certificate: Mapped[str] = mapped_column(sa.Text())
    issued_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))

    source: Mapped[str] = mapped_column(sa.String(10), server_default="tracker")


class SourceRule(Base):
    __tablename__ = "vehicle_source_rules"
    __table_args__ = (
        sa.ForeignKeyConstraint(["vehicle_id", "tenant_id"], ["vehicles.id", "vehicles.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "vehicle_id", "event_at"],
            [
                "vehicle_positions.tenant_id",
                "vehicle_positions.trip_id",
                "vehicle_positions.vehicle_id",
                "vehicle_positions.at",
            ],
        ),
        sa.Index("ix_vehicle_source_rules", "tenant_id", "vehicle_id", "trip_id", "event_at", "created_at"),
        sa.CheckConstraint("days BETWEEN 1 AND 36500", name="days"),
        sa.CheckConstraint("silence BETWEEN 30 AND 3600", name="silence"),
        sa.CheckConstraint("(trip_id IS NULL)=(event_at IS NULL)", name="target"),
    )
    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    vehicle_id: Mapped[str] = mapped_column(sa.String(128))
    trip_id: Mapped[str | None] = mapped_column(sa.String(128))
    event_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    main: Mapped[str] = mapped_column(sa.String(10))
    backup: Mapped[str | None] = mapped_column(sa.String(10))
    days: Mapped[int | None]
    silence: Mapped[int]
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
