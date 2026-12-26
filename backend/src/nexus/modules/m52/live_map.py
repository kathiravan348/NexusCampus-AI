"""Where the buses are now: transport managers see their campuses, families only their own child's running bus."""

from collections import defaultdict
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import distinct_on

from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized, Resource
from nexus.core.schemas import Contract
from nexus.modules.m01.models import Campus, Institution
from nexus.modules.m52 import arrivals
from nexus.modules.m52.models import RouteStop, TransportRoute, TransportTrip, Vehicle, VehiclePosition
from nexus.modules.m52.position_models import SourceRule
from nexus.modules.m52.position_retention import visible
from nexus.modules.m52.service import MANAGE

DEFAULT_SILENCE = 120

# Trip and stop of the caller's own children, or of the learner who asks, on the day of the trip.
# Explicit responsibility, as for bus messages: an old link or a court restriction shows nothing.
_OWN = sa.text("""
SELECT DISTINCT t.id, s.stop_id
FROM transport_trips t
JOIN stop_assignments s ON s.route_id=t.route_id AND s.tenant_id=t.tenant_id
    AND t.date BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
JOIN learners l ON l.id=s.learner_id AND l.tenant_id=s.tenant_id
JOIN institutions i ON i.id=l.institution_id AND i.tenant_id=l.tenant_id
WHERE t.status='running' AND t.date=(now() AT TIME ZONE i.time_zone)::date AND (
    l.person_id=:person OR EXISTS (
        SELECT 1 FROM guardian_relationships g
        WHERE g.learner_person_id=l.person_id AND g.tenant_id=l.tenant_id AND g.guardian_person_id=:person
        AND g.parental_responsibility AND g.pickup_right <> 'court_restricted'
        AND t.date BETWEEN g.effective_from AND coalesce(g.effective_to,'infinity'::date)
    ))
""")


class LiveStop(Contract):
    id: str
    name: str
    latitude: float
    longitude: float
    scheduled: datetime
    arrival: datetime | None
    passed: bool


class LiveBus(Contract):
    trip_id: str
    route: str
    plate: str
    at: datetime | None
    latitude: float | None
    longitude: float | None
    silent: bool
    delay_minutes: int | None
    late: bool
    stops: list[LiveStop]


async def own_stops(auth: Authorized) -> dict[str, set[str]]:
    found: dict[str, set[str]] = defaultdict(set)
    for trip, stop in await auth.ctx.db.execute(_OWN, {"person": auth.ctx.person_id}):
        found[trip].add(stop)
    return found


async def buses(auth: Authorized, page: PageQuery) -> Page[LiveBus]:
    own = await own_stops(auth)
    rows = await auth.ctx.db.execute(
        sa.select(TransportTrip, TransportRoute.name, Vehicle.plate, Campus.id, Institution)
        .join(TransportRoute, TransportRoute.id == TransportTrip.route_id)
        .join(Vehicle, Vehicle.id == TransportTrip.vehicle_id)
        .join(Campus, Campus.id == TransportRoute.campus_id)
        .join(Institution, Institution.id == Campus.institution_id)
        .where(TransportTrip.status == "running")
        .order_by(TransportRoute.name, TransportTrip.id)
    )
    now = datetime.now(UTC)
    shown = []
    for trip, route, plate, campus, school in rows:
        zone = ZoneInfo(school.time_zone)
        place = Resource(group_id=school.group_id, institution_id=school.id, campus_id=campus)
        office = auth.grants.allows(MANAGE, place)
        if trip.date == now.astimezone(zone).date() and (office or trip.id in own):
            shown.append((trip, route, plate, zone, office))
    part = shown[page.offset : page.offset + page.page_size]
    trips = [row[0] for row in part]
    stops, points, silence = await _stops(auth, trips), await _points(auth, trips), await _silence(auth, trips)
    items = [
        _bus(row, stops[row[0].route_id], points[row[0].id], silence.get(row[0].vehicle_id), own, now) for row in part
    ]
    return Page.of(items, len(shown), page)


def _bus(
    row: tuple[TransportTrip, str, str, ZoneInfo, bool],
    stops: list[RouteStop],
    points: list[arrivals.Point],
    silence: int | None,
    own: dict[str, set[str]],
    now: datetime,
) -> LiveBus:
    trip, route, plate, zone, office = row
    placed = [stop for stop in stops if stop.latitude or stop.longitude]
    planned = [arrivals.Planned(_when(trip.date, s.scheduled_time, zone), s.latitude, s.longitude) for s in placed]
    state = arrivals.progress(planned, points)
    last = points[-1] if points else None
    heard = last.at if last else trip.started_at
    silent = heard is None or now - heard > timedelta(seconds=silence or DEFAULT_SILENCE)
    return LiveBus(
        trip_id=trip.id,
        route=route,
        plate=plate,
        at=last.at if last else None,
        latitude=last.latitude if last else None,
        longitude=last.longitude if last else None,
        silent=silent,
        delay_minutes=state.delay,
        late=(state.delay or 0) >= arrivals.LATE_MINUTES,
        stops=[
            LiveStop(
                id=stop.id,
                name=stop.name,
                latitude=stop.latitude,
                longitude=stop.longitude,
                scheduled=plan.at,
                # An old position says nothing about when the bus comes.
                arrival=None if silent else state.arrivals[index],
                passed=index < state.passed,
            )
            for index, (stop, plan) in enumerate(zip(placed, planned, strict=True))
            if office or stop.id in own[trip.id]
        ],
    )


def _when(day: date, clock: str, zone: ZoneInfo) -> datetime:
    return datetime.combine(day, time.fromisoformat(clock), zone).astimezone(UTC)


async def _stops(auth: Authorized, trips: list[TransportTrip]) -> dict[str, list[RouteStop]]:
    found: dict[str, list[RouteStop]] = defaultdict(list)
    for stop in await auth.ctx.db.scalars(
        sa.select(RouteStop)
        .where(RouteStop.route_id.in_({trip.route_id for trip in trips}))
        .order_by(RouteStop.route_id, RouteStop.stop_order)
    ):
        found[stop.route_id].append(stop)
    return found


async def _points(auth: Authorized, trips: list[TransportTrip]) -> dict[str, list[arrivals.Point]]:
    """Positions of every bus used on the trip, so progress survives a change of bus."""
    found: dict[str, list[arrivals.Point]] = defaultdict(list)
    for trip, at, latitude, longitude in await auth.ctx.db.execute(
        sa.select(VehiclePosition.trip_id, VehiclePosition.at, VehiclePosition.latitude, VehiclePosition.longitude)
        .where(VehiclePosition.trip_id.in_([trip.id for trip in trips]), visible())
        .order_by(VehiclePosition.trip_id, VehiclePosition.at)
    ):
        found[trip].append(arrivals.Point(at, latitude, longitude))
    return found


async def _silence(auth: Authorized, trips: list[TransportTrip]) -> dict[str, int]:
    rows = await auth.ctx.db.execute(
        sa.select(SourceRule.vehicle_id, SourceRule.silence)
        .where(SourceRule.vehicle_id.in_({trip.vehicle_id for trip in trips}), SourceRule.trip_id.is_(None))
        .ext(distinct_on(SourceRule.vehicle_id))
        .order_by(SourceRule.vehicle_id, SourceRule.created_at.desc(), SourceRule.id.desc())
    )
    return {vehicle: seconds for vehicle, seconds in rows}
