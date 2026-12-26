"""Dashboards of transport, hostel, canteen, store, events and trips (NEX-863).

For people who manage the module, at the campuses of that right. Health, safeguarding, a meal refused for an allergy
and a missing person are not counted here (D343).
"""

from collections.abc import Awaitable, Callable
from datetime import datetime, time, timedelta
from typing import Any

from sqlalchemy import ColumnElement, Select, and_, func, or_, select

from nexus.modules.m01.places import campuses_at
from nexus.modules.m15.places import learners_at
from nexus.modules.m28.home_movement import TRANSPORT
from nexus.modules.m28.home_parts import Dashboard, Figure, Found
from nexus.modules.m28.module_core import count
from nexus.modules.m28.viewer import Viewer
from nexus.modules.m53.models import BedAllocation, HostelBlock, HostelRoom, OutPass
from nexus.modules.m54.models import DailyMenu, MealPlan, PosSale, PosSaleRefund, PreOrder
from nexus.modules.m55.models import ShopOrder, ShopSale
from nexus.modules.m64.models import CampusEvent, EventRegistration
from nexus.modules.m66.models import Trip, TripConsent, TripLearner, TripVersion

EVENT_DAYS, TRIP_DAYS = timedelta(days=7), timedelta(days=14)
HOSTEL, CANTEEN, STORE = "/campus/hostel", "/campus/canteen", "/campus/store"
EVENTS, TRIPS = "/campus/events", "/campus/trips"
HOSTEL_MANAGE, PASS_APPROVE, MENU_MANAGE = "m53.hostel.manage", "m53.outpass.approve", "m54.menu.manage"
STORE_MANAGE, EVENTS_MANAGE, TRIPS_MANAGE = "m55.store.manage", "m64.events.manage", "m66.trips.manage"
type Find = Callable[[Viewer, str], Awaitable[Found | None]]


def _is_today(v: Viewer, moment: Any) -> ColumnElement[bool]:
    start = datetime.combine(v.today, time.min, v.zone)
    end = datetime.combine(v.today + timedelta(days=1), time.min, v.zone)
    return and_(moment >= start, moment < end)


def _rooms(v: Viewer, right: str) -> Select[str]:
    blocks = select(HostelBlock.id).where(HostelBlock.campus_id.in_(campuses_at(v.auth, right)))
    return select(HostelRoom.id).where(HostelRoom.block_id.in_(blocks))


async def _beds_in_use(v: Viewer, right: str) -> Found:
    return await count(v, BedAllocation.status == "active", BedAllocation.room_id.in_(_rooms(v, right)))


async def _beds_free(v: Viewer, right: str) -> Found:
    """Beds of the rooms in use, less those given to somebody."""
    usable = _rooms(v, right).where(
        HostelRoom.active, HostelRoom.block_id.in_(select(HostelBlock.id).where(HostelBlock.active))
    )
    beds = select(func.coalesce(func.sum(HostelRoom.beds), 0)).where(HostelRoom.id.in_(usable))
    taken = select(func.count()).where(BedAllocation.status == "active", BedAllocation.room_id.in_(usable))
    db = v.auth.ctx.db
    return Found(max(0, int(await db.scalar(beds) or 0) - int(await db.scalar(taken) or 0)))


def _boarders(v: Viewer, right: str) -> Select[str]:
    return select(BedAllocation.learner_id).where(
        BedAllocation.status == "active", BedAllocation.room_id.in_(_rooms(v, right))
    )


async def _passes(v: Viewer, right: str) -> Found:
    return await count(v, OutPass.status == "requested", OutPass.learner_id.in_(_boarders(v, right)))


async def _boarders_late(v: Viewer, right: str) -> Found:
    late = or_(OutPass.status == "overdue", and_(OutPass.status == "out", OutPass.return_by < v.now))
    return await count(v, late, OutPass.learner_id.in_(_boarders(v, right)))


async def _meals_ordered(v: Viewer, right: str) -> Found:
    menus = select(DailyMenu.id).where(DailyMenu.date == v.today, DailyMenu.campus_id.in_(campuses_at(v.auth, right)))
    return await count(v, PreOrder.status == "placed", PreOrder.daily_menu_id.in_(menus))


async def _canteen_sales(v: Viewer, right: str) -> Found:
    voided = select(PosSaleRefund.pos_sale_id).where(PosSaleRefund.kind == "void")
    here = PosSale.campus_id.in_(campuses_at(v.auth, right))
    return await count(v, _is_today(v, PosSale.at), here, PosSale.id.not_in(voided))


async def _meal_plans(v: Viewer, right: str) -> Found:
    runs = and_(MealPlan.status == "active", MealPlan.starts_on <= v.today, MealPlan.ends_on >= v.today)
    return await count(v, runs, MealPlan.learner_id.in_(learners_at(v.auth, right)))


def _shop(status: str) -> Find:
    async def find(v: Viewer, right: str) -> Found:
        return await count(v, ShopOrder.status == status, ShopOrder.campus_id.in_(campuses_at(v.auth, right)))

    return find


async def _shop_sales(v: Viewer, right: str) -> Found:
    here = ShopSale.campus_id.in_(campuses_at(v.auth, right))
    return await count(v, ShopSale.kind == "sale", _is_today(v, ShopSale.at), here)


def _events_at(v: Viewer, right: str) -> ColumnElement[bool]:
    """Events of the campuses, and those of the whole organisation."""
    return or_(CampusEvent.campus_id.is_(None), CampusEvent.campus_id.in_(campuses_at(v.auth, right)))


async def _events_soon(v: Viewer, right: str) -> Found:
    soon = and_(CampusEvent.starts_at > v.now, CampusEvent.starts_at <= v.now + EVENT_DAYS)
    return await count(v, CampusEvent.status == "published", soon, _events_at(v, right))


async def _events_draft(v: Viewer, right: str) -> Found:
    return await count(v, CampusEvent.status == "draft", _events_at(v, right))


async def _registrations(v: Viewer, right: str) -> Found:
    coming = select(CampusEvent.id).where(
        CampusEvent.status == "published", CampusEvent.starts_at > v.now, _events_at(v, right)
    )
    return await count(v, EventRegistration.status == "registered", EventRegistration.event_id.in_(coming))


def _trips_at(v: Viewer, right: str) -> ColumnElement[bool]:
    return Trip.campus_id.in_(campuses_at(v.auth, right))


async def _trips_now(v: Viewer, right: str) -> Found:
    return await count(v, Trip.status == "running", _trips_at(v, right))


async def _trips_soon(v: Viewer, right: str) -> Found:
    leaves = select(TripVersion.id).where(
        TripVersion.trip_id == Trip.id,
        TripVersion.version == Trip.current_version,
        TripVersion.departs_at > v.now,
        TripVersion.departs_at <= v.now + TRIP_DAYS,
    )
    ready = Trip.status.in_(("open_for_consent", "confirmed"))
    return await count(v, ready, leaves.exists(), _trips_at(v, right))


async def _consents_open(v: Viewer, right: str) -> Found:
    trip = select(Trip.id).where(Trip.id == TripLearner.trip_id, Trip.status == "open_for_consent", _trips_at(v, right))
    answered = select(TripConsent.id).where(
        TripConsent.trip_id == TripLearner.trip_id,
        TripConsent.learner_id == TripLearner.learner_id,
        TripConsent.trip_version
        == select(Trip.current_version).where(Trip.id == TripLearner.trip_id).correlate(TripLearner).scalar_subquery(),
    )
    return await count(v, TripLearner.trip_id.in_(trip.correlate(TripLearner)), ~answered.exists())


def _figure(code: str, module: str, right: str, href: str, find: Find) -> Figure:
    return Figure(code, module, right, "count", href, find)


CAMPUS: dict[str, Dashboard] = {
    "M52": Dashboard(TRANSPORT.figures),
    "M53": Dashboard(
        (
            _figure("bedsInUse", "M53", HOSTEL_MANAGE, HOSTEL, _beds_in_use),
            _figure("bedsFree", "M53", HOSTEL_MANAGE, HOSTEL, _beds_free),
            _figure("outPassesToDecide", "M53", PASS_APPROVE, HOSTEL, _passes),
            _figure("boardersLate", "M53", PASS_APPROVE, HOSTEL, _boarders_late),
        )
    ),
    "M54": Dashboard(
        (
            _figure("mealsOrdered", "M54", MENU_MANAGE, CANTEEN, _meals_ordered),
            _figure("canteenSales", "M54", MENU_MANAGE, CANTEEN, _canteen_sales),
            _figure("mealPlansActive", "M54", MENU_MANAGE, CANTEEN, _meal_plans),
        )
    ),
    "M55": Dashboard(
        (
            _figure("shopToPrepare", "M55", STORE_MANAGE, STORE, _shop("paid")),
            _figure("shopToCollect", "M55", STORE_MANAGE, STORE, _shop("ready")),
            _figure("shopSales", "M55", STORE_MANAGE, STORE, _shop_sales),
        )
    ),
    "M64": Dashboard(
        (
            _figure("eventsSoon", "M64", EVENTS_MANAGE, EVENTS, _events_soon),
            _figure("eventRegistrations", "M64", EVENTS_MANAGE, EVENTS, _registrations),
            _figure("eventsDraft", "M64", EVENTS_MANAGE, EVENTS, _events_draft),
        )
    ),
    "M66": Dashboard(
        (
            _figure("outingsNow", "M66", TRIPS_MANAGE, TRIPS, _trips_now),
            _figure("outingsSoon", "M66", TRIPS_MANAGE, TRIPS, _trips_soon),
            _figure("consentsOpen", "M66", TRIPS_MANAGE, TRIPS, _consents_open),
        )
    ),
}
