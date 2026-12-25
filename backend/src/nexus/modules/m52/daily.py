"""Calendar-backed trip scheduling. Never expose the driver's profile or rider ids on public trip reads."""

from datetime import timedelta
from uuid import uuid4

from sqlalchemy import or_, select

from nexus.core.permissions import Resource
from nexus.core.schemas import Contract
from nexus.modules.m01.models import AcademicCalendar, Campus, Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m52.models import StopAssignment, TransportRoute, TransportTrip, Vehicle
from nexus.modules.m52.service import MANAGE
from nexus.modules.m52.transfer_models import Replacement
from nexus.modules.m52.writes import Writer
from nexus.modules.m60.write_router import Day, RecordId, WriteInput
from nexus.modules.m60.writes import invalid_field


class ScheduleIn(WriteInput):
    route_id: RecordId
    vehicle_id: RecordId
    driver_staff_profile_id: RecordId
    starts_on: Day
    ends_on: Day
    replace_trip_id: RecordId | None


class ScheduleOut(Contract):
    id: str
    scheduled: int
    skipped: int
    missing: int


async def schedule(writer: Writer, data: ScheduleIn) -> ScheduleOut:
    span = (data.ends_on - data.starts_on).days
    if not 0 <= span <= 30 or (data.replace_trip_id and span):
        raise invalid_field("endsOn")
    await writer.serialize("dispatch")
    db = writer.auth.ctx.db
    route = await writer.get(TransportRoute, data.route_id, lock=True)
    campus = await writer.get(Campus, route.campus_id)
    institution = campus.institution_id
    group = await db.scalar(select(Institution.group_id).where(Institution.id == institution))
    place = Resource(group_id=group, institution_id=institution, campus_id=campus.id)
    if not writer.auth.grants.allows(MANAGE, place):
        raise not_found()
    vehicle = await writer.get(Vehicle, data.vehicle_id, lock=True)
    driver = await writer.get(RoleProfile, data.driver_staff_profile_id)
    if driver.kind != "staff" or driver.institution_id != institution or driver.campus_id not in (None, campus.id):
        raise not_found()
    if not route.active or not vehicle.active or driver.status != "active":
        raise conflict()
    calendars = list(
        await db.scalars(
            select(AcademicCalendar).where(
                AcademicCalendar.institution_id == institution,
                AcademicCalendar.starts_on <= data.ends_on,
                AcademicCalendar.ends_on >= data.starts_on,
            )
        )
    )
    scheduled = skipped = missing = 0
    for offset in range(span + 1):
        day = data.starts_on + timedelta(days=offset)
        calendar = next((cal for cal in calendars if cal.starts_on <= day <= cal.ends_on), None)
        if calendar is None or any(h["date"] == day.isoformat() for h in calendar.holidays):
            if data.replace_trip_id:
                raise conflict()
            skipped += 1
            continue
        if driver.effective_from > day or (driver.effective_to and driver.effective_to < day):
            raise conflict("driverStaffProfileId")
        reserved = (
            select(Replacement.trip_id)
            .join(TransportTrip, TransportTrip.id == Replacement.trip_id)
            .where(
                TransportTrip.date == day,
                or_(
                    Replacement.original_id == vehicle.id,
                    (TransportTrip.status == "running")
                    & or_(Replacement.vehicle_id == vehicle.id, Replacement.driver_id == driver.id),
                ),
            )
        )
        if await db.scalar(reserved):
            raise conflict()
        existing = list(
            await db.scalars(
                select(TransportTrip)
                .where(
                    TransportTrip.route_id == route.id,
                    TransportTrip.date == day,
                    TransportTrip.status != "cancelled",
                )
                .with_for_update()
            )
        )
        riders = set(
            await db.scalars(
                select(StopAssignment.learner_id).where(
                    StopAssignment.route_id == route.id,
                    StopAssignment.valid_from <= day,
                    or_(StopAssignment.valid_to.is_(None), StopAssignment.valid_to >= day),
                )
            )
        )
        if len(riders) > vehicle.seats:
            raise conflict("vehicleId")
        if data.replace_trip_id:
            trip = next((row for row in existing if row.id == data.replace_trip_id), None)
            if trip is None:
                raise not_found()
            if trip.status != "scheduled":
                raise conflict()
            if trip.vehicle_id != vehicle.id or trip.driver_staff_profile_id != driver.id:
                trip.taker_id = trip.backup_id = None
                trip.leader_id = trip.leader_age = None
            missing = len(set(trip.scheduled_riders or []) - riders)
        else:
            if existing:
                raise conflict("routeId")
            trip = TransportTrip(
                id=f"trip-{uuid4()}",
                tenant_id=writer.tenant_id,
                route_id=route.id,
                date=day,
                status="scheduled",
                scheduled_riders=sorted(riders),
            )
            db.add(trip)
        trip.driver_staff_profile_id = driver.id
        trip.vehicle_id = vehicle.id
        await db.flush()
        await writer.audit("transportTrip", trip.id, "vehicleId", "driverStaffProfileId", "date", "routeId")
        scheduled += 1
    return ScheduleOut(id=route.id, scheduled=scheduled, skipped=skipped, missing=missing)
