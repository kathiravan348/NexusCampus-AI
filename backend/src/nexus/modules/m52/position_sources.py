"""Only the active vehicle and assigned staff can supply a position."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import or_, select

from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m47.service import own_active_staff
from nexus.modules.m52 import (
    duties,
    position_tracker,
    service,
)
from nexus.modules.m52 import (
    position_retention as policy,
)
from nexus.modules.m52 import (
    position_schemas as schema,
)
from nexus.modules.m52.models import (
    DriverAssignment,
    TransportRoute,
    TransportTrip,
    Vehicle,
    VehiclePosition,
    VehicleTracker,
)
from nexus.modules.m52.position_models import SourceRule
from nexus.modules.m52.writes import Writer
from nexus.modules.online import conflict, not_found


async def status(auth: Authorized, vehicle_id: str) -> schema.Status:
    db = auth.ctx.db
    await own_active_staff(auth)
    vehicle = await db.get(Vehicle, vehicle_id)
    if not vehicle or not vehicle.active:
        raise not_found()
    rule = await policy.settings(db, vehicle_id)
    now = datetime.now(UTC)
    trip = await db.scalar(
        select(TransportTrip.id)
        .where(TransportTrip.vehicle_id == vehicle_id, TransportTrip.status == "running")
        .order_by(TransportTrip.started_at.desc())
    )
    registered = await db.scalars(
        select(VehicleTracker.source).where(
            VehicleTracker.vehicle_id == vehicle_id,
            VehicleTracker.revoked_at.is_(None),
            VehicleTracker.expires_at > now,
        )
    )
    return schema.Status(
        vehicle_id=vehicle_id,
        main=rule.main,
        backup=rule.backup,
        silence=rule.silence,
        days=rule.days,
        active=await policy.active(db, rule, trip, now) if trip else None,
        registered=list(registered),
    )


async def configure(writer: Writer, data: schema.Settings | schema.Registration | schema.Expiry) -> schema.Status:
    vehicle = await writer.get(Vehicle, data.vehicle_id, lock=True)
    if not vehicle.active:
        raise not_found()
    now = datetime.now(UTC)
    db = writer.auth.ctx.db
    if isinstance(data, schema.Registration):
        await position_tracker.register(writer, data, now)
    else:
        row = SourceRule(
            id=new_id("vsr"), vehicle_id=vehicle.id, tenant_id=vehicle.tenant_id, created_at=now, days=data.days
        )
        if isinstance(data, schema.Expiry):
            trip = await writer.get(TransportTrip, data.trip_id)
            await duties.place(writer.auth, trip, service.MANAGE)
            if not await db.scalar(
                select(VehiclePosition.at).where(
                    VehiclePosition.vehicle_id == vehicle.id,
                    VehiclePosition.trip_id == trip.id,
                    VehiclePosition.at == data.at,
                    policy.visible(),
                )
            ):
                raise not_found()
            base = await policy.settings(db, vehicle.id)
            row.trip_id, row.event_at = trip.id, data.at
            row.main, row.backup, row.silence = base.main, base.backup, base.silence
        else:
            if data.main == data.backup:
                raise conflict()
            row.main, row.backup, row.silence = data.main, data.backup, data.silence
        db.add(row)
        await writer.audit(
            "vehicleSource", row.id, "vehicleId", "tripId", "eventAt", "main", "backup", "days", "silence"
        )
    await db.flush()
    return await status(writer.auth, vehicle.id)


async def options(auth: Authorized, trip: TransportTrip, staff: str) -> list[schema.Phone]:
    if trip.status != "running" or not trip.started_at:
        return []
    db = auth.ctx.db
    vehicle = await db.get(Vehicle, trip.vehicle_id)
    if not vehicle or not vehicle.active:
        return []
    driver = trip.driver_staff_profile_id
    if not driver:
        driver = await db.scalar(
            select(DriverAssignment.driver_staff_profile_id)
            .where(
                DriverAssignment.vehicle_id == vehicle.id,
                DriverAssignment.valid_from <= trip.date,
                or_(DriverAssignment.valid_to.is_(None), DriverAssignment.valid_to >= trip.date),
            )
            .order_by(DriverAssignment.valid_from.desc(), DriverAssignment.id)
        )
    if staff not in (driver, trip.taker_id, trip.backup_id):
        return []
    resource, zone, route = await duties.place(auth, trip, duties.TAKE)
    now = datetime.now(UTC)
    if trip.date != now.astimezone(zone).date():
        return []
    rule = await policy.settings(db, vehicle.id)
    sources = []
    if staff == driver:
        sources.append("driver")
    if staff in (trip.taker_id, trip.backup_id) and await duties.eligible(auth, trip, resource, staff):
        sources.append("staff")
    current = await policy.active(db, rule, trip.id, now)
    return [
        schema.Phone(
            trip_id=trip.id,
            vehicle_id=vehicle.id,
            route=route,
            source=s,
            available=s == rule.main or current != rule.main,
        )
        for s in sources
        if s in (rule.main, rule.backup)
    ]


async def phones(auth: Authorized) -> list[schema.Phone]:
    staff = await own_active_staff(auth)
    db = auth.ctx.db
    from nexus.modules.m01.models import Campus
    from nexus.modules.m01.places import in_places

    stmt = (
        select(TransportTrip)
        .join(TransportRoute, TransportRoute.id == TransportTrip.route_id)
        .join(Campus, Campus.id == TransportRoute.campus_id)
        .where(TransportTrip.status == "running", in_places(auth, duties.TAKE, Campus.institution_id, Campus.id))
        .order_by(TransportTrip.id)
    )
    rows = []
    for trip in await db.scalars(stmt):
        rows.extend(await options(auth, trip, staff))
    return rows


async def phone(writer: Writer, data: schema.Sample) -> schema.Receipt:
    vehicle = await writer.get(Vehicle, data.vehicle_id, lock=True)
    trip = await writer.get(TransportTrip, data.trip_id, lock=True)
    if vehicle.id != trip.vehicle_id or not any(
        p.source == data.source and p.available for p in await options(writer.auth, trip, writer.staff_id)
    ):
        raise not_found()
    db = writer.auth.ctx.db
    now = datetime.now(UTC)
    if abs(now - data.at) > timedelta(seconds=30):
        raise conflict()
    data = data.model_copy(update={"at": min(data.at, now)})
    rule = await policy.settings(db, vehicle.id)
    accepted = await policy.store(db, trip, rule, data.source, data, now)
    if accepted:
        await writer.audit("vehiclePosition", trip.id, "source", "at")
    return schema.Receipt(accepted=accepted, at=data.at)
