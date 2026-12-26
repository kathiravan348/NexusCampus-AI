"""M66 long-journey travel writes: driving rule, bus stops/drivers with overlap check and hired bus (NEX-835)."""

from datetime import UTC, datetime, time, timedelta
from itertools import pairwise
from uuid import uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import delete, func, select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m52.models import RouteStop, TransportTrip
from nexus.modules.m56.writes import Writer
from nexus.modules.m66 import groups_view, journey, travel_view
from nexus.modules.m66.group_models import TripBus
from nexus.modules.m66.journey_models import TripJourneyCheckpoint
from nexus.modules.m66.models import Trip
from nexus.modules.m66.travel_models import (
    InstitutionDrivingRule,
    TripBusDriver,
    TripBusPaper,
    TripBusStop,
    TripHiredBus,
)
from nexus.modules.m66.travel_schemas import (
    DrivingRuleIn,
    HiredBusIn,
    TripBusDriverIn,
    TripBusTravelPlanIn,
    TripTravelViewOut,
)


async def _seal(cipher: FieldCipher, tenant_id: str, field: str, value: str) -> str:
    try:
        return await cipher.encrypt(key_name(tenant_id, "tenant_data"), field, value)
    except KeyDestroyed:
        raise conflict() from None


async def _check_own_driver_available(
    auth: Authorized,
    trip: Trip,
    bus_id: str,
    drivers: list[TripBusDriverIn],
    tz: ZoneInfo,
) -> None:
    db = auth.ctx.db
    own = [d for d in drivers if d.staff_profile_id is not None]
    if not own:
        return

    # 1. Self-overlap within submitted list for the same staff driver.
    by_staff: dict[str, list[TripBusDriverIn]] = {}
    for d in own:
        assert d.staff_profile_id is not None
        by_staff.setdefault(d.staff_profile_id, []).append(d)
    for sid, periods in by_staff.items():
        periods.sort(key=lambda p: p.starts_at)
        for a, b in pairwise(periods):
            if b.starts_at < a.ends_at:
                raise conflict()

        # 2. Active staff profile across the driving days.
        profile = await db.scalar(
            select(RoleProfile).where(RoleProfile.id == sid, RoleProfile.kind == "staff")
        )
        if profile is None or profile.status != "active":
            raise conflict()
        for p in periods:
            start_day = p.starts_at.astimezone(tz).date()
            end_day = p.ends_at.astimezone(tz).date()
            if profile.effective_from > start_day or (
                profile.effective_to is not None and profile.effective_to < end_day
            ):
                raise conflict()

            # 3. Overlap with any other trip bus (this trip or another non-cancelled trip).
            clash = await db.scalar(
                select(TripBusDriver.id)
                .join(Trip, Trip.id == TripBusDriver.trip_id)
                .where(
                    TripBusDriver.staff_profile_id == sid,
                    TripBusDriver.bus_id != bus_id,
                    Trip.status != "cancelled",
                    TripBusDriver.starts_at < p.ends_at,
                    TripBusDriver.ends_at > p.starts_at,
                )
                .limit(1)
            )
            if clash is not None:
                raise conflict()

            # 4. Overlap with any non-cancelled M52 transport_trips run on those dates.
            runs = list(
                await db.scalars(
                    select(TransportTrip).where(
                        TransportTrip.driver_staff_profile_id == sid,
                        TransportTrip.status != "cancelled",
                        TransportTrip.date >= start_day,
                        TransportTrip.date <= end_day,
                    )
                )
            )
            for run in runs:
                stop_times = list(
                    await db.scalars(
                        select(RouteStop.scheduled_time)
                        .where(RouteStop.route_id == run.route_id)
                        .order_by(RouteStop.stop_order)
                    )
                )
                if stop_times:
                    h0, m0 = (int(x) for x in stop_times[0].split(":"))
                    h1, m1 = (int(x) for x in stop_times[-1].split(":"))
                    run_start = datetime.combine(run.date, time(h0, m0), tzinfo=tz)
                    run_end = datetime.combine(run.date, time(h1, m1), tzinfo=tz)
                    if run_end <= run_start:
                        run_end = run_start + timedelta(minutes=60)
                else:
                    run_start = datetime.combine(run.date, time(0, 0), tzinfo=tz)
                    run_end = run_start + timedelta(days=1)
                if run_start < p.ends_at and run_end > p.starts_at:
                    raise conflict()


async def save_driving_rule(writer: Writer, trip_id: str, body: DrivingRuleIn) -> TripTravelViewOut:
    if writer.staff_id is None:
        raise forbidden()
    auth = writer.auth
    db = auth.ctx.db
    trip, resource, active_staff = await journey.scoped_trip(auth, trip_id, lock=True, require_manage=True)
    school, _, _ = await travel_view.trip_school_context(auth, trip)
    now = datetime.now(UTC)
    existing = await db.scalar(
        select(InstitutionDrivingRule).where(InstitutionDrivingRule.institution_id == school.id).with_for_update()
    )
    if existing is None:
        db.add(
            InstitutionDrivingRule(
                tenant_id=trip.tenant_id,
                institution_id=school.id,
                max_drive_minutes=body.max_drive_minutes,
                min_break_minutes=body.min_break_minutes,
                max_daily_drive_minutes=body.max_daily_drive_minutes,
                source=body.source,
                verified_by_staff_profile_id=writer.staff_id,
                verified_at=now,
            )
        )
    else:
        existing.max_drive_minutes = body.max_drive_minutes
        existing.min_break_minutes = body.min_break_minutes
        existing.max_daily_drive_minutes = body.max_daily_drive_minutes
        existing.source = body.source
        existing.verified_by_staff_profile_id = writer.staff_id
        existing.verified_at = now
    await db.flush()
    await writer.audit(
        "institutionDrivingRule",
        school.id,
        "maxDriveMinutes",
        "minBreakMinutes",
        "maxDailyDriveMinutes",
        "source",
        "verifiedAt",
    )
    return await travel_view.build_travel_view(auth, trip, resource, active_staff)


async def save_bus_travel_plan(
    writer: Writer, trip_id: str, bus_id: str, body: TripBusTravelPlanIn
) -> TripTravelViewOut:
    if writer.staff_id is None or "\x00" in bus_id:
        raise forbidden()
    auth = writer.auth
    db = auth.ctx.db
    trip, resource, active_staff = await journey.scoped_trip(auth, trip_id, lock=True, require_record=True)
    can_manage, _ = await groups_view.can_manage_groups(auth, trip)
    if not can_manage:
        raise forbidden()
    if body.trip_version != trip.current_version or trip.status in ("completed", "cancelled"):
        raise conflict()
    bus = await db.scalar(
        select(TripBus)
        .where(TripBus.id == bus_id, TripBus.trip_id == trip.id, TripBus.trip_version == trip.current_version)
        .with_for_update()
    )
    if bus is None:
        raise not_found()
    _, tz, _ = await travel_view.trip_school_context(auth, trip)
    await _check_own_driver_available(auth, trip, bus.id, body.drivers, tz)

    if body.school_phone is not None:
        bus.school_phone = body.school_phone

    await db.execute(delete(TripBusStop).where(TripBusStop.bus_id == bus.id))
    await db.execute(delete(TripBusDriver).where(TripBusDriver.bus_id == bus.id))
    await db.flush()

    max_pos = await db.scalar(
        select(func.max(TripJourneyCheckpoint.position)).where(
            TripJourneyCheckpoint.trip_id == trip.id,
            TripJourneyCheckpoint.trip_version == trip.current_version,
            TripJourneyCheckpoint.position < 100,
        )
    )
    next_pos = (max_pos + 1) if max_pos is not None else 0
    now = datetime.now(UTC)

    for i, s in enumerate(body.stops):
        cp_id: str | None = None
        if s.create_checkpoint:
            if next_pos >= 100:
                raise conflict()
            cp_id = f"trip-checkpoint-{uuid4()}"
            label = f"{s.kind.replace('_', ' ').title()}: {s.place}"[:100].strip()
            db.add(
                TripJourneyCheckpoint(
                    id=cp_id,
                    tenant_id=trip.tenant_id,
                    trip_id=trip.id,
                    trip_version=trip.current_version,
                    position=next_pos,
                    kind="stop",
                    name=label,
                    place=s.place,
                    planned_at=s.planned_at,
                    created_by_staff_profile_id=writer.staff_id,
                    created_at=now,
                )
            )
            next_pos += 1
        db.add(
            TripBusStop(
                id=f"trip-bus-stop-{uuid4()}",
                tenant_id=trip.tenant_id,
                trip_id=trip.id,
                trip_version=trip.current_version,
                bus_id=bus.id,
                position=i,
                kind=s.kind,
                place=s.place,
                planned_at=s.planned_at,
                minutes=s.minutes,
                checkpoint_id=cp_id,
            )
        )

    for i, d in enumerate(body.drivers):
        db.add(
            TripBusDriver(
                id=f"trip-bus-driver-{uuid4()}",
                tenant_id=trip.tenant_id,
                trip_id=trip.id,
                trip_version=trip.current_version,
                bus_id=bus.id,
                position=i,
                role=d.role,
                staff_profile_id=d.staff_profile_id,
                starts_at=d.starts_at,
                ends_at=d.ends_at,
            )
        )
    await db.flush()
    await writer.audit("tripBusTravel", bus.id, "tripId", "stops", "drivers", "schoolPhone")
    return await travel_view.build_travel_view(auth, trip, resource, active_staff)


async def save_hired_bus(
    writer: Writer, trip_id: str, bus_id: str, body: HiredBusIn, cipher: FieldCipher
) -> TripTravelViewOut:
    if writer.staff_id is None or "\x00" in bus_id:
        raise forbidden()
    auth = writer.auth
    db = auth.ctx.db
    trip, resource, active_staff = await journey.scoped_trip(auth, trip_id, lock=True, require_record=True)
    can_manage, _ = await groups_view.can_manage_groups(auth, trip)
    if not can_manage:
        raise forbidden()
    if body.trip_version != trip.current_version or trip.status in ("completed", "cancelled"):
        raise conflict()
    bus = await db.scalar(
        select(TripBus)
        .where(TripBus.id == bus_id, TripBus.trip_id == trip.id, TripBus.trip_version == trip.current_version)
        .with_for_update()
    )
    if bus is None:
        raise not_found()
    if bus.vehicle_id is not None:
        raise conflict()

    sealed_name = await _seal(cipher, trip.tenant_id, travel_view.DRIVER_NAME_FIELD, body.driver_name)
    sealed_phone = await _seal(cipher, trip.tenant_id, travel_view.DRIVER_PHONE_FIELD, body.driver_phone)
    now = datetime.now(UTC)

    bus.is_hired = True
    if body.school_phone is not None:
        bus.school_phone = body.school_phone

    existing = await db.scalar(select(TripHiredBus).where(TripHiredBus.bus_id == bus.id).with_for_update())
    if existing is None:
        db.add(
            TripHiredBus(
                id=f"trip-hired-bus-{uuid4()}",
                tenant_id=trip.tenant_id,
                trip_id=trip.id,
                trip_version=trip.current_version,
                bus_id=bus.id,
                company=body.company,
                plate=body.plate,
                seats=body.seats,
                driver_name=sealed_name,
                driver_phone=sealed_phone,
                updated_at=now,
                updated_by_staff_profile_id=writer.staff_id,
            )
        )
    else:
        existing.company = body.company
        existing.plate = body.plate
        existing.seats = body.seats
        existing.driver_name = sealed_name
        existing.driver_phone = sealed_phone
        existing.updated_at = now
        existing.updated_by_staff_profile_id = writer.staff_id

    await db.execute(delete(TripBusPaper).where(TripBusPaper.bus_id == bus.id))
    await db.flush()
    for p in body.papers:
        db.add(
            TripBusPaper(
                id=f"trip-bus-paper-{uuid4()}",
                tenant_id=trip.tenant_id,
                trip_id=trip.id,
                trip_version=trip.current_version,
                bus_id=bus.id,
                kind=p.kind,
                last4=p.last4,
                valid_until=p.valid_until,
                checked_by_staff_profile_id=writer.staff_id,
                checked_at=now,
            )
        )
    await db.flush()
    await writer.audit(
        "tripHiredBus",
        bus.id,
        "tripId",
        "company",
        "plate",
        "seats",
        "papers",
        "driverName",
        "driverPhone",
    )
    return await travel_view.build_travel_view(auth, trip, resource, active_staff)
