"""The homes of transport and gate staff (NEX-856): numbers of today only, never a rider, visitor or child."""

from datetime import datetime, time, timedelta

from sqlalchemy import ColumnElement, and_, func, select, union

from nexus.modules.m15.places import learners_at
from nexus.modules.m28.home_parts import Figure, Found, Home
from nexus.modules.m28.viewer import Viewer
from nexus.modules.m37.models import PickupCheck
from nexus.modules.m52.models import TransportTrip
from nexus.modules.m52.service import MANAGE as TRANSPORT_MANAGE
from nexus.modules.m52.service import routes_at
from nexus.modules.m60.models import VisitorPass
from nexus.modules.m60.pickup import Handover
from nexus.modules.m60.places import reaches
from nexus.modules.m60.service import GATE_RECORD, PICKUP_VERIFY, VISITOR_MANAGE, VISITOR_READ


async def _count(v: Viewer, *where: ColumnElement[bool]) -> Found:
    return Found(int(await v.auth.ctx.db.scalar(select(func.count()).where(*where)) or 0))


def trips_today(v: Viewer, right: str) -> ColumnElement[bool]:
    trip = TransportTrip
    return and_(trip.date == v.today, trip.status != "cancelled", trip.route_id.in_(routes_at(v.auth, right)))


def trips_no_taker(v: Viewer, right: str) -> ColumnElement[bool]:
    """Trips of today that have not started and have nobody to take attendance."""
    return and_(trips_today(v, right), TransportTrip.status == "scheduled", TransportTrip.taker_id.is_(None))


def visitors_late(v: Viewer, right: str) -> ColumnElement[bool]:
    """Visitors still inside after the end of their visit."""
    return and_(
        VisitorPass.status == "checked_in", VisitorPass.expected_to < v.now, reaches(v.auth, VisitorPass, right)
    )


async def _trips(v: Viewer, right: str) -> Found:
    return await _count(v, trips_today(v, right))


async def _running(v: Viewer, right: str) -> Found:
    return await _count(v, trips_today(v, right), TransportTrip.status == "running")


async def _delayed(v: Viewer, right: str) -> Found:
    return await _count(v, trips_today(v, right), TransportTrip.status == "running", TransportTrip.delay_minutes > 0)


async def _no_taker(v: Viewer, right: str) -> Found:
    return await _count(v, trips_no_taker(v, right))


async def _inside(v: Viewer, right: str) -> Found:
    return await _count(v, VisitorPass.status == "checked_in", reaches(v.auth, VisitorPass, right))


async def _expected(v: Viewer, right: str) -> Found:
    """Announced for today and not here yet."""
    midnight = datetime.combine(v.today + timedelta(days=1), time.min, v.zone)
    return await _count(
        v,
        VisitorPass.status == "pre_registered",
        VisitorPass.expected_from < midnight,
        VisitorPass.expected_to >= v.now,
        reaches(v.auth, VisitorPass, right),
    )


async def _late(v: Viewer, right: str) -> Found:
    return await _count(v, visitors_late(v, right))


async def _collected(v: Viewer, right: str) -> Found:
    """Children handed over today, at the gate or by the early years team (the rule of `m60/pickup.py`)."""
    gate = select(Handover.learner_id).where(Handover.day == v.today, Handover.guardian_id.is_not(None))
    early = select(PickupCheck.learner_id).where(
        PickupCheck.date == v.today, PickupCheck.kind == "pick_up", PickupCheck.outcome == "released"
    )
    both = union(gate, early).subquery()
    here = select(func.count()).select_from(both).where(both.c.learner_id.in_(learners_at(v.auth, right)))
    return Found(int(await v.auth.ctx.db.scalar(here) or 0))


async def _runs_transport(v: Viewer) -> bool:
    return not v.leader and v.auth.grants.has(TRANSPORT_MANAGE)


async def _works_at_gate(v: Viewer) -> bool:
    return not v.leader and any(v.auth.grants.has(right) for right in (VISITOR_MANAGE, GATE_RECORD))


TRANSPORT = Home(
    "transport",
    _runs_transport,
    (
        Figure("tripsToday", "M52", TRANSPORT_MANAGE, "count", "/campus/transport", _trips),
        Figure("tripsRunning", "M52", TRANSPORT_MANAGE, "count", "/campus/transport", _running),
        Figure("tripsDelayed", "M52", TRANSPORT_MANAGE, "count", "/campus/transport", _delayed),
        Figure("tripsNoTaker", "M52", TRANSPORT_MANAGE, "count", "/campus/transport", _no_taker),
    ),
)
GATE = Home(
    "gate",
    _works_at_gate,
    (
        Figure("visitorsInside", "M60", VISITOR_READ, "count", "/campus/visitors", _inside),
        Figure("visitorsExpected", "M60", VISITOR_READ, "count", "/campus/visitors", _expected),
        Figure("visitorsLate", "M60", VISITOR_READ, "count", "/campus/visitors", _late),
        Figure("childrenCollected", "M60", PICKUP_VERIFY, "count", "/campus/visitors", _collected),
    ),
)
