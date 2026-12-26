"""M66 long-journey travel view, driving-rule breach checks, departure gate and audited contacts (NEX-835)."""

from datetime import date, datetime, timedelta
from typing import cast
from zoneinfo import ZoneInfo

from sqlalchemy import select

from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.permissions import Authorized, Resource
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m01.models import Campus, Institution
from nexus.modules.m47.service import not_found
from nexus.modules.m52.models import Vehicle
from nexus.modules.m61.service import audit
from nexus.modules.m66 import groups_view, journey, service
from nexus.modules.m66.group_models import TripBus
from nexus.modules.m66.models import Trip
from nexus.modules.m66.travel_models import (
    InstitutionDrivingRule,
    TripBusDriver,
    TripBusPaper,
    TripBusStop,
    TripHiredBus,
)
from nexus.modules.m66.travel_schemas import (
    REQUIRED_PAPERS,
    BusPaperKind,
    DriverRole,
    DriverSheetStopOut,
    DrivingBreachOut,
    DrivingRuleOut,
    DrivingRuleStatus,
    HiredBusSummaryOut,
    HiredDriverContactOut,
    HiredDriverContactsOut,
    TravelStopKind,
    TripBusDriverOut,
    TripBusPaperOut,
    TripBusStopOut,
    TripBusTravelOut,
    TripDriverSheetOut,
    TripTravelViewOut,
)

DRIVER_NAME_FIELD = "trip_hired_buses.driver_name"
DRIVER_PHONE_FIELD = "trip_hired_buses.driver_phone"


async def trip_school_context(auth: Authorized, trip: Trip) -> tuple[Institution, ZoneInfo, date]:
    row = (
        await auth.ctx.db.execute(
            select(Institution).join(Campus, Campus.institution_id == Institution.id).where(Campus.id == trip.campus_id)
        )
    ).scalar_one_or_none()
    if row is None:
        raise not_found()
    plan = await service.current_version(auth, trip)
    tz = ZoneInfo(row.time_zone)
    return row, tz, plan.returns_at.astimezone(tz).date()


async def _unseal(cipher: FieldCipher, tenant_id: str, field: str, value: str) -> str | None:
    try:
        return await cipher.decrypt(key_name(tenant_id, "tenant_data"), field, value)
    except (FieldUnreadable, KeyDestroyed):
        return None


def _compute_breaches(
    rule: InstitutionDrivingRule | None,
    buses: list[TripBus],
    drivers: list[TripBusDriver],
    staff_names: dict[str, str],
    tz: ZoneInfo,
) -> list[DrivingBreachOut]:
    if rule is None:
        return []
    bus_labels = {b.id: b.label for b in buses}
    # Own staff are followed across every bus of the trip; a hired driver has no identity beyond the bus.
    grouped: dict[tuple[str, str], list[TripBusDriver]] = {}
    for d in drivers:
        key = ("", d.staff_profile_id) if d.staff_profile_id else (d.bus_id, f"hired:{d.role}")
        grouped.setdefault(key, []).append(d)

    breaches: list[DrivingBreachOut] = []
    for (_, driver_key), periods in grouped.items():
        periods.sort(key=lambda r: (r.starts_at, r.id))
        # A hired driver's name is sealed: the screen says "hired driver" in the reader's language.
        label = None if driver_key.startswith("hired:") else staff_names.get(driver_key, driver_key)
        role = cast(DriverRole, periods[0].role)
        stretch = 0
        prev_end: datetime | None = None
        daily: dict[date, int] = {}
        day_bus: dict[date, str] = {}
        for p in periods:
            bus_id = p.bus_id
            dur = int((p.ends_at - p.starts_at).total_seconds() // 60)
            if prev_end is not None:
                gap = int((p.starts_at - prev_end).total_seconds() // 60)
                if 0 < gap < rule.min_break_minutes:
                    breaches.append(
                        DrivingBreachOut(
                            bus_id=bus_id,
                            bus_label=bus_labels.get(bus_id, bus_id),
                            kind="break_too_short",
                            driver_label=label,
                            driver_role=role,
                            actual_minutes=gap,
                            limit_minutes=rule.min_break_minutes,
                            source=rule.source,
                        )
                    )
                    stretch += dur
                elif gap <= 0:
                    stretch += dur
                else:
                    stretch = dur
            else:
                stretch = dur
            if stretch > rule.max_drive_minutes:
                breaches.append(
                    DrivingBreachOut(
                        bus_id=bus_id,
                        bus_label=bus_labels.get(bus_id, bus_id),
                        kind="stretch_too_long",
                        driver_label=label,
                        driver_role=role,
                        actual_minutes=stretch,
                        limit_minutes=rule.max_drive_minutes,
                        source=rule.source,
                    )
                )
            prev_end = p.ends_at
            # Accumulate driving minutes per local calendar day.
            cur = p.starts_at.astimezone(tz)
            end = p.ends_at.astimezone(tz)
            while cur < end:
                next_day = datetime(cur.year, cur.month, cur.day, tzinfo=tz) + timedelta(days=1)
                seg_end = min(end, next_day)
                mins = int((seg_end - cur).total_seconds() // 60)
                daily[cur.date()] = daily.get(cur.date(), 0) + mins
                day_bus[cur.date()] = bus_id
                cur = seg_end
        for day, day_mins in sorted(daily.items()):
            bus_id = day_bus[day]
            if day_mins > rule.max_daily_drive_minutes:
                breaches.append(
                    DrivingBreachOut(
                        bus_id=bus_id,
                        bus_label=bus_labels.get(bus_id, bus_id),
                        kind="daily_limit_exceeded",
                        driver_label=label,
                        driver_role=role,
                        actual_minutes=day_mins,
                        limit_minutes=rule.max_daily_drive_minutes,
                        source=rule.source,
                    )
                )
    return breaches


def _bus_readiness(
    bus: TripBus,
    vehicle: Vehicle | None,
    hired: TripHiredBus | None,
    papers: list[TripBusPaper],
    return_date: date,
) -> tuple[bool, bool | None, list[BusPaperKind], list[BusPaperKind]]:
    if bus.is_hired:
        by_kind = {p.kind: p for p in papers}
        missing = [k for k in REQUIRED_PAPERS if k not in by_kind]
        expired = [k for k in REQUIRED_PAPERS if k in by_kind and by_kind[k].valid_until < return_date]
        ready = hired is not None and not missing and not expired
        return ready, None, missing, expired
    if bus.vehicle_id is not None:
        valid = (
            vehicle is not None
            and vehicle.active
            and vehicle.fitness_certificate_expires_on is not None
            and vehicle.fitness_certificate_expires_on >= return_date
        )
        return valid, valid, [], []
    # Neither a school vehicle nor a hired bus is named, so nothing about it has been checked.
    return False, None, [], []


async def buses_ready_for_departure(auth: Authorized, trip: Trip) -> bool:
    """True iff each bus is a hired one with contact and 5 valid papers, or an own vehicle with valid fitness."""
    db = auth.ctx.db
    tv = (trip.id, trip.current_version)
    buses = list(
        await db.scalars(
            select(TripBus).where(TripBus.trip_id == tv[0], TripBus.trip_version == tv[1]).order_by(TripBus.position)
        )
    )
    if not buses:
        return True
    _, _, return_date = await trip_school_context(auth, trip)
    v_ids = [b.vehicle_id for b in buses if b.vehicle_id is not None]
    vehicles = {v.id: v for v in await db.scalars(select(Vehicle).where(Vehicle.id.in_(v_ids)))} if v_ids else {}
    hired_map = {
        h.bus_id: h
        for h in await db.scalars(
            select(TripHiredBus).where(TripHiredBus.trip_id == tv[0], TripHiredBus.trip_version == tv[1])
        )
    }
    papers_by_bus: dict[str, list[TripBusPaper]] = {}
    for p in await db.scalars(
        select(TripBusPaper).where(TripBusPaper.trip_id == tv[0], TripBusPaper.trip_version == tv[1])
    ):
        papers_by_bus.setdefault(p.bus_id, []).append(p)
    for b in buses:
        ready, _, _, _ = _bus_readiness(
            b,
            vehicles.get(b.vehicle_id) if b.vehicle_id else None,
            hired_map.get(b.id),
            papers_by_bus.get(b.id, []),
            return_date,
        )
        if not ready:
            return False
    return True


async def build_travel_view(
    auth: Authorized, trip: Trip, resource: Resource, active_staff: str | None
) -> TripTravelViewOut:
    db = auth.ctx.db
    school, tz, return_date = await trip_school_context(auth, trip)
    tv = (trip.id, trip.current_version)
    buses = list(
        await db.scalars(
            select(TripBus).where(TripBus.trip_id == tv[0], TripBus.trip_version == tv[1]).order_by(TripBus.position)
        )
    )
    stops = list(
        await db.scalars(
            select(TripBusStop)
            .where(TripBusStop.trip_id == tv[0], TripBusStop.trip_version == tv[1])
            .order_by(TripBusStop.position)
        )
    )
    drivers = list(
        await db.scalars(
            select(TripBusDriver)
            .where(TripBusDriver.trip_id == tv[0], TripBusDriver.trip_version == tv[1])
            .order_by(TripBusDriver.position)
        )
    )
    hired_rows = list(
        await db.scalars(select(TripHiredBus).where(TripHiredBus.trip_id == tv[0], TripHiredBus.trip_version == tv[1]))
    )
    paper_rows = list(
        await db.scalars(select(TripBusPaper).where(TripBusPaper.trip_id == tv[0], TripBusPaper.trip_version == tv[1]))
    )
    rule = await db.scalar(select(InstitutionDrivingRule).where(InstitutionDrivingRule.institution_id == school.id))
    v_ids = [b.vehicle_id for b in buses if b.vehicle_id is not None]
    vehicles = {v.id: v for v in await db.scalars(select(Vehicle).where(Vehicle.id.in_(v_ids)))} if v_ids else {}
    actor_ids = (
        {d.staff_profile_id for d in drivers if d.staff_profile_id}
        | {p.checked_by_staff_profile_id for p in paper_rows}
        | ({rule.verified_by_staff_profile_id} if rule else set())
    )
    s_names = await journey.staff_names(auth, actor_ids)
    hired_map = {h.bus_id: h for h in hired_rows}
    stops_by_bus: dict[str, list[TripBusStop]] = {}
    for s in stops:
        stops_by_bus.setdefault(s.bus_id, []).append(s)
    drivers_by_bus: dict[str, list[TripBusDriver]] = {}
    for d in drivers:
        drivers_by_bus.setdefault(d.bus_id, []).append(d)
    papers_by_bus: dict[str, list[TripBusPaper]] = {}
    for p in paper_rows:
        papers_by_bus.setdefault(p.bus_id, []).append(p)

    breaches = _compute_breaches(rule, buses, drivers, s_names, tz)
    rule_status: DrivingRuleStatus = "unconfigured" if rule is None else "breaches_found" if breaches else "within_rule"
    can_manage, _ = await groups_view.can_manage_groups(auth, trip)
    can_edit_rule = auth.grants.allows(service.MANAGE, resource) and active_staff is not None

    out_buses: list[TripBusTravelOut] = []
    for b in buses:
        veh = vehicles.get(b.vehicle_id) if b.vehicle_id else None
        hired = hired_map.get(b.id)
        b_papers = papers_by_bus.get(b.id, [])
        ready, own_valid, missing_p, expired_p = _bus_readiness(b, veh, hired, b_papers, return_date)
        hired_out = (
            HiredBusSummaryOut(
                company=hired.company,
                plate=hired.plate,
                seats=hired.seats,
                has_driver_contact=True,
                papers=[
                    TripBusPaperOut(
                        kind=cast(BusPaperKind, p.kind),
                        last4=p.last4,
                        valid_until=p.valid_until,
                        valid_for_return=p.valid_until >= return_date,
                        checked_by_name=s_names.get(p.checked_by_staff_profile_id, p.checked_by_staff_profile_id),
                        checked_at=p.checked_at,
                    )
                    for p in sorted(b_papers, key=lambda r: r.kind)
                ],
                missing_papers=missing_p,
                expired_papers=expired_p,
                ready_for_departure=ready,
            )
            if hired is not None
            else None
        )
        out_buses.append(
            TripBusTravelOut(
                bus_id=b.id,
                label=b.label,
                seats=b.seats,
                is_hired=b.is_hired,
                vehicle_id=b.vehicle_id,
                own_vehicle_plate=veh.plate if veh else None,
                own_fitness_expires_on=veh.fitness_certificate_expires_on if veh else None,
                own_fitness_valid=own_valid,
                school_phone=b.school_phone,
                stops=[
                    TripBusStopOut(
                        id=s.id,
                        position=s.position,
                        kind=cast(TravelStopKind, s.kind),
                        place=s.place,
                        planned_at=s.planned_at,
                        minutes=s.minutes,
                        checkpoint_id=s.checkpoint_id,
                    )
                    for s in stops_by_bus.get(b.id, [])
                ],
                drivers=[
                    TripBusDriverOut(
                        id=d.id,
                        position=d.position,
                        role=cast(DriverRole, d.role),
                        staff_profile_id=d.staff_profile_id,
                        driver_name=s_names.get(d.staff_profile_id, d.staff_profile_id) if d.staff_profile_id else None,
                        starts_at=d.starts_at,
                        ends_at=d.ends_at,
                    )
                    for d in drivers_by_bus.get(b.id, [])
                ],
                hired=hired_out,
                ready_for_departure=ready,
            )
        )
    return TripTravelViewOut(
        trip_id=trip.id,
        trip_version=trip.current_version,
        return_date=return_date,
        time_zone=school.time_zone,
        can_manage=can_manage,
        can_edit_rule=can_edit_rule,
        driving_rule=(
            DrivingRuleOut(
                institution_id=rule.institution_id,
                max_drive_minutes=rule.max_drive_minutes,
                min_break_minutes=rule.min_break_minutes,
                max_daily_drive_minutes=rule.max_daily_drive_minutes,
                source=rule.source,
                verified_by_staff_profile_id=rule.verified_by_staff_profile_id,
                verified_by_name=s_names.get(rule.verified_by_staff_profile_id, rule.verified_by_staff_profile_id),
                verified_at=rule.verified_at,
            )
            if rule is not None
            else None
        ),
        rule_status=rule_status,
        breaches=breaches,
        buses=out_buses,
        all_buses_ready=all(b.ready_for_departure for b in out_buses),
    )


async def get_travel_view(auth: Authorized, trip_id: str) -> TripTravelViewOut:
    trip, resource, active_staff = await journey.scoped_trip(auth, trip_id)
    return await build_travel_view(auth, trip, resource, active_staff)


async def get_hired_contacts(auth: Authorized, trip_id: str, cipher: FieldCipher) -> HiredDriverContactsOut:
    """Audited sensitive read of sealed hired driver name and phone; trip staff/managers only."""
    trip, _, _ = await journey.scoped_trip(auth, trip_id)
    db = auth.ctx.db
    tv = (trip.id, trip.current_version)
    buses = {
        b.id: b.label
        for b in await db.scalars(select(TripBus).where(TripBus.trip_id == tv[0], TripBus.trip_version == tv[1]))
    }
    rows = list(
        await db.scalars(
            select(TripHiredBus)
            .where(TripHiredBus.trip_id == tv[0], TripHiredBus.trip_version == tv[1])
            .order_by(TripHiredBus.bus_id)
        )
    )
    items = [
        HiredDriverContactOut(
            bus_id=h.bus_id,
            bus_label=buses.get(h.bus_id, h.bus_id),
            company=h.company,
            plate=h.plate,
            driver_name=await _unseal(cipher, trip.tenant_id, DRIVER_NAME_FIELD, h.driver_name),
            driver_phone=await _unseal(cipher, trip.tenant_id, DRIVER_PHONE_FIELD, h.driver_phone),
        )
        for h in rows
    ]
    await audit(auth, "m66.hiredDriverContact.read", "trip", trip.id, "driverName", "driverPhone")
    return HiredDriverContactsOut(trip_id=trip.id, trip_version=trip.current_version, items=items)


async def get_driver_sheet(auth: Authorized, trip_id: str, bus_id: str) -> TripDriverSheetOut:
    """Driver sheet: stops, times and school phone ONLY — zero learner, staff or family data."""
    if "\x00" in bus_id:
        raise not_found()
    trip, _, _ = await journey.scoped_trip(auth, trip_id)
    db = auth.ctx.db
    bus = await db.scalar(
        select(TripBus).where(
            TripBus.id == bus_id, TripBus.trip_id == trip.id, TripBus.trip_version == trip.current_version
        )
    )
    if bus is None:
        raise not_found()
    school, _, _ = await trip_school_context(auth, trip)
    plan = await service.current_version(auth, trip)
    stops = list(
        await db.scalars(
            select(TripBusStop)
            .where(TripBusStop.bus_id == bus.id, TripBusStop.trip_version == trip.current_version)
            .order_by(TripBusStop.position)
        )
    )
    return TripDriverSheetOut(
        trip_title=trip.title,
        bus_label=bus.label,
        destination=plan.destination,
        departs_at=plan.departs_at,
        returns_at=plan.returns_at,
        time_zone=school.time_zone,
        school_name=school.name,
        school_phone=bus.school_phone,
        stops=[
            DriverSheetStopOut(
                kind=cast(TravelStopKind, s.kind),
                place=s.place,
                planned_at=s.planned_at,
                minutes=s.minutes,
            )
            for s in stops
        ],
    )
