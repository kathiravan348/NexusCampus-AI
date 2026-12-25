"""M52 transport mappings."""

from datetime import date, datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base

_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)
_TRIP_STEPS = ("started", "ended")
_STAFF = ["role_profiles.id", "role_profiles.tenant_id"]


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


class TransportRoute(Base):
    __tablename__ = "transport_routes"
    __table_args__ = (
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_transport_routes_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "code", name="uq_transport_routes_tenant_code"),
        sa.CheckConstraint("code COLLATE \"C\" ~ '^[A-Z0-9][A-Z0-9-]{0,15}$'", name="rule_1"),
        sa.CheckConstraint(_label("name", 200), name="rule_2"),
        sa.CheckConstraint("direction IN ('to_campus','from_campus')", name="rule_3"),
        sa.Index("ix_transport_routes_tenant_code", "tenant_id", "code"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    campus_id: Mapped[str] = mapped_column(sa.String(128))
    code: Mapped[str] = mapped_column(sa.Text())
    name: Mapped[str] = mapped_column(sa.Text())
    direction: Mapped[str] = mapped_column(sa.Text())
    active: Mapped[bool] = mapped_column(sa.Boolean())


class RouteStop(Base):
    __tablename__ = "transport_route_stops"
    __table_args__ = (
        sa.ForeignKeyConstraint(["route_id", "tenant_id"], ["transport_routes.id", "transport_routes.tenant_id"]),
        sa.UniqueConstraint(
            "tenant_id",
            "route_id",
            "stop_order",
            name="uq_transport_route_stops_tenant_route_id_stop_order",
            deferrable=True,
            initially="DEFERRED",
        ),
        sa.CheckConstraint(_label("name", 80), name="rule_1"),
        sa.CheckConstraint("stop_order BETWEEN 1 AND 60", name="rule_2"),
        sa.CheckConstraint("scheduled_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'", name="rule_3"),
        sa.CheckConstraint("latitude BETWEEN -90 AND 90", name="rule_4"),
        sa.CheckConstraint("longitude BETWEEN -180 AND 180", name="rule_5"),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True)
    route_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    name: Mapped[str] = mapped_column(sa.Text())
    stop_order: Mapped[int] = mapped_column(sa.Integer())
    scheduled_time: Mapped[str] = mapped_column(sa.Text())
    latitude: Mapped[float] = mapped_column(sa.Double())
    longitude: Mapped[float] = mapped_column(sa.Double())


class Vehicle(Base):
    __tablename__ = "vehicles"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_vehicles_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "plate", name="uq_vehicles_tenant_plate"),
        sa.CheckConstraint("plate COLLATE \"C\" ~ '^[A-Z0-9][A-Z0-9 -]{1,14}$'", name="rule_1"),
        sa.CheckConstraint("seats BETWEEN 4 AND 90", name="rule_2"),
        sa.CheckConstraint("kind IN ('bus','minibus','van','car')", name="rule_3"),
        sa.CheckConstraint(_label("tracker_provider", 40), name="rule_4"),
        sa.Index("ix_vehicles_tenant_plate", "tenant_id", "plate"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    plate: Mapped[str] = mapped_column(sa.Text())
    seats: Mapped[int] = mapped_column(sa.Integer())
    kind: Mapped[str] = mapped_column(sa.Text())
    tracker_provider: Mapped[str | None] = mapped_column(sa.Text())
    fitness_certificate_expires_on: Mapped[date | None] = mapped_column(sa.Date())
    active: Mapped[bool] = mapped_column(sa.Boolean())


class DriverAssignment(Base):
    __tablename__ = "driver_assignments"
    __table_args__ = (
        sa.ForeignKeyConstraint(["vehicle_id", "tenant_id"], ["vehicles.id", "vehicles.tenant_id"]),
        sa.ForeignKeyConstraint(["driver_staff_profile_id", "tenant_id"], _STAFF),
        sa.ForeignKeyConstraint(["attendant_staff_profile_id", "tenant_id"], _STAFF),
        sa.UniqueConstraint("id", "tenant_id", name="uq_driver_assignments_ref_tenant"),
        sa.CheckConstraint("attendant_staff_profile_id <> driver_staff_profile_id", name="rule_1"),
        sa.CheckConstraint("valid_to >= valid_from", name="rule_2"),
        sa.Index("ix_driver_assignments_tenant_vehicle_id", "tenant_id", "vehicle_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    vehicle_id: Mapped[str] = mapped_column(sa.String(128))
    driver_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    attendant_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    valid_from: Mapped[date] = mapped_column(sa.Date())
    valid_to: Mapped[date | None] = mapped_column(sa.Date())


class StopAssignment(Base):
    __tablename__ = "stop_assignments"
    __table_args__ = (
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["route_id", "stop_id", "tenant_id"],
            ["transport_route_stops.route_id", "transport_route_stops.id", "transport_route_stops.tenant_id"],
            name="fk_stop_assignments_route_stop_tenant",
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_stop_assignments_ref_tenant"),
        sa.CheckConstraint("valid_to >= valid_from", name="rule_1"),
        sa.Index("ix_stop_assignments_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index("ix_stop_assignments_tenant_route_id", "tenant_id", "route_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    route_id: Mapped[str] = mapped_column(sa.String(128))
    stop_id: Mapped[str] = mapped_column(sa.String(128))
    valid_from: Mapped[date] = mapped_column(sa.Date())
    valid_to: Mapped[date | None] = mapped_column(sa.Date())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class TransportTrip(Base):
    __tablename__ = "transport_trips"
    __table_args__ = (
        sa.ForeignKeyConstraint(["driver_staff_profile_id", "tenant_id"], _STAFF, name="fk_trip_driver"),
        sa.ForeignKeyConstraint(
            ["leader_id", "tenant_id"], ["learners.id", "learners.tenant_id"], name="fk_trip_leader"
        ),
        sa.CheckConstraint(
            "(leader_age IS NULL AND leader_id IS NULL) OR "
            "(leader_age IS NOT NULL AND leader_age BETWEEN 1 AND 99 AND leader_id IS NOT NULL)",
            name="leader_age",
        ),
        *(
            sa.ForeignKeyConstraint([key, "tenant_id"], _STAFF, name=f"fk_duty_{key}")
            for key in ("taker_id", "backup_id")
        ),
        sa.CheckConstraint(
            "backup_id IS NULL OR (taker_id IS NOT NULL AND backup_id <> taker_id)", name="different_duty_staff"
        ),
        sa.ForeignKeyConstraint(["route_id", "tenant_id"], ["transport_routes.id", "transport_routes.tenant_id"]),
        sa.ForeignKeyConstraint(["vehicle_id", "tenant_id"], ["vehicles.id", "vehicles.tenant_id"]),
        *(sa.ForeignKeyConstraint([f"{step}_by_staff_profile_id", "tenant_id"], _STAFF) for step in _TRIP_STEPS),
        sa.UniqueConstraint("id", "tenant_id", name="uq_transport_trips_ref_tenant"),
        *(
            sa.UniqueConstraint("tenant_id", f"{step}_client_id", name=f"uq_transport_trips_tenant_{step}_client_id")
            for step in _TRIP_STEPS
        ),
        sa.CheckConstraint("status IN ('scheduled','running','completed','cancelled')", name="rule_1"),
        sa.CheckConstraint("(status IN ('running','completed')) = (started_at IS NOT NULL)", name="rule_2"),
        sa.CheckConstraint("(status = 'completed') = (ended_at IS NOT NULL)", name="rule_3"),
        sa.CheckConstraint("ended_at >= started_at", name="rule_4"),
        sa.CheckConstraint("delay_minutes BETWEEN 0 AND 600", name="rule_5"),
        sa.Index("ix_transport_trips_tenant_route_id_date", "tenant_id", "route_id", "date"),
        sa.Index("ix_transport_trips_tenant_vehicle_id", "tenant_id", "vehicle_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    route_id: Mapped[str] = mapped_column(sa.String(128))
    vehicle_id: Mapped[str] = mapped_column(sa.String(128))
    date: Mapped[date] = mapped_column(sa.Date())
    status: Mapped[str] = mapped_column(sa.Text())
    started_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    delay_minutes: Mapped[int | None] = mapped_column(sa.Integer())
    driver_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    dispatch_phone: Mapped[str | None] = mapped_column(sa.String(16))
    leader_id: Mapped[str | None] = mapped_column(sa.String(128))
    leader_age: Mapped[int | None] = mapped_column(sa.Integer())
    taker_id: Mapped[str | None] = mapped_column(sa.String(128))
    backup_id: Mapped[str | None] = mapped_column(sa.String(128))
    scheduled_riders: Mapped[list[str] | None] = mapped_column(ARRAY(sa.String(128)))
    started_client_id: Mapped[UUID | None] = mapped_column(sa.UUID(as_uuid=True))
    started_device_id: Mapped[str | None] = mapped_column(sa.String(128))
    started_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    ended_client_id: Mapped[UUID | None] = mapped_column(sa.UUID(as_uuid=True))
    ended_device_id: Mapped[str | None] = mapped_column(sa.String(128))
    ended_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))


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


class BoardingScan(Base):
    __tablename__ = "boarding_scans"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["transport_trips.id", "transport_trips.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["recorded_by_staff_profile_id", "tenant_id"], _STAFF),
        sa.UniqueConstraint("id", "tenant_id", name="uq_boarding_scans_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_boarding_scans_tenant_client_id"),
        sa.CheckConstraint("event IN ('boarded','alighted','absent')", name="rule_1"),
        sa.CheckConstraint("method IN ('card','qr','manual')", name="rule_2"),
        sa.Index("ix_boarding_scans_tenant_trip_id_at", "tenant_id", "trip_id", "at"),
        sa.Index("ix_boarding_scans_tenant_learner_id", "tenant_id", "learner_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    stop_id: Mapped[str] = mapped_column(sa.String(128))
    event: Mapped[str] = mapped_column(sa.Text())
    method: Mapped[str] = mapped_column(sa.Text())
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(128))
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))


class DelayAlert(Base):
    __tablename__ = "delay_alerts"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["transport_trips.id", "transport_trips.tenant_id"]),
        sa.ForeignKeyConstraint(["sent_by_staff_profile_id", "tenant_id"], _STAFF),
        sa.UniqueConstraint("id", "tenant_id", name="uq_delay_alerts_ref_tenant"),
        sa.CheckConstraint("delay_minutes BETWEEN 1 AND 600", name="rule_1"),
        sa.CheckConstraint(_label("message", 300), name="rule_2"),
        sa.CheckConstraint("recipients >= 0", name="rule_3"),
        sa.Index("ix_delay_alerts_tenant_trip_id", "tenant_id", "trip_id"),
        sa.Index("ix_delay_alerts_tenant_sent_at", "tenant_id", "sent_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    delay_minutes: Mapped[int] = mapped_column(sa.Integer())
    message: Mapped[str] = mapped_column(sa.Text())
    sent_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    sent_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    recipients: Mapped[int] = mapped_column(sa.Integer())


class RouteSuggestion(Base):
    __tablename__ = "route_suggestions"
    __table_args__ = (
        sa.ForeignKeyConstraint(["route_id", "tenant_id"], ["transport_routes.id", "transport_routes.tenant_id"]),
        sa.ForeignKeyConstraint(["decided_by_staff_profile_id", "tenant_id"], _STAFF),
        sa.UniqueConstraint("id", "tenant_id", name="uq_route_suggestions_ref_tenant"),
        sa.CheckConstraint("kind IN ('reorder_stops','delay_prediction')", name="rule_1"),
        sa.CheckConstraint(_label("summary", 500), name="rule_2"),
        sa.CheckConstraint(
            "cardinality(reasons) BETWEEN 1 AND 5 AND array_ndims(reasons) = 1 "
            "AND array_lower(reasons, 1) = 1 AND array_position(reasons, NULL) IS NULL",
            name="rule_3",
        ),
        sa.CheckConstraint(_label("reasons[1]", 300), name="rule_4"),
        sa.CheckConstraint(_label("reasons[2]", 300), name="rule_5"),
        sa.CheckConstraint(_label("reasons[3]", 300), name="rule_6"),
        sa.CheckConstraint(_label("reasons[4]", 300), name="rule_7"),
        sa.CheckConstraint(_label("reasons[5]", 300), name="rule_8"),
        sa.CheckConstraint("decision IN ('pending','accepted','edited','rejected')", name="rule_9"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)", name="rule_10"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_at IS NOT NULL)", name="rule_11"),
        sa.CheckConstraint("decided_at >= created_at", name="rule_12"),
        sa.Index("ix_route_suggestions_tenant_created_at", "tenant_id", "created_at"),
        sa.Index("ix_route_suggestions_tenant_route_id", "tenant_id", "route_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    route_id: Mapped[str] = mapped_column(sa.String(128))
    kind: Mapped[str] = mapped_column(sa.Text())
    summary: Mapped[str] = mapped_column(sa.Text())
    reasons: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    decision: Mapped[str] = mapped_column(sa.Text())
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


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
        sa.Index("uq_vehicle_trackers_live", "vehicle_id", unique=True, postgresql_where=sa.text("revoked_at IS NULL")),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    vehicle_id: Mapped[str] = mapped_column(sa.String(128))
    certificate_fingerprint: Mapped[str] = mapped_column(sa.String(64))
    certificate: Mapped[str] = mapped_column(sa.Text())
    issued_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
