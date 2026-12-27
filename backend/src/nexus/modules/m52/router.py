"""M52 transport read routes."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import not_found, read_page
from nexus.modules.m52 import alerts as delay_alerts
from nexus.modules.m52 import (
    clearance,
    crew,
    duties,
    family,
    leaders,
    live_map,
    pickup,
    position_retention,
    position_sources,
    service,
    transfer,
)
from nexus.modules.m52 import position_schemas as ps
from nexus.modules.m52.models import (
    BoardingScan,
    DelayAlert,
    DriverAssignment,
    RouteSuggestion,
    StopAssignment,
    TransportRoute,
    TransportTrip,
    Vehicle,
    VehiclePosition,
)
from nexus.modules.m52.schemas import (
    BoardingScanOut,
    DelayAlertOut,
    DriverAssignmentOut,
    RouteSuggestionOut,
    StopAssignmentOut,
    TransportRouteOut,
    TransportTripOut,
    VehicleOut,
    VehiclePositionOut,
)

router = APIRouter(prefix="/api/v1", tags=["m52"])
Read = Annotated[Authorized, Depends(require(service.READ, "M52"), scope="function")]
StaffManage = Annotated[Authorized, Depends(require(service.MANAGE, "M52", people_only=True), scope="function")]
Manage = Annotated[Authorized, Depends(require(service.MANAGE, "M52"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
RouteId = Annotated[str | None, Query(alias="routeId")]
LearnerId = Annotated[str | None, Query(alias="learnerId")]
TripId = Annotated[str | None, Query(alias="tripId")]
VehicleId = Annotated[str | None, Query(alias="vehicleId")]


@router.get("/transport-routes")
async def routes(
    auth: Read,
    page: Paging,
    campus_id: Annotated[str | None, Query(alias="campusId")] = None,
    direction: str | None = None,
    active: str | None = None,
) -> Page[TransportRouteOut]:
    campus_id = service.filter_value(campus_id, "campusId")
    direction = service.filter_value(direction, "direction", ("to_campus", "from_campus"))
    enabled = service.active_filter(active)
    stmt = select(TransportRoute).order_by(TransportRoute.code, TransportRoute.id)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(TransportRoute.active.is_(True))
    if campus_id is not None:
        stmt = stmt.where(TransportRoute.campus_id == campus_id)
    if direction is not None:
        stmt = stmt.where(TransportRoute.direction == direction)
    if enabled is not None:
        stmt = stmt.where(TransportRoute.active.is_(enabled))
    return await service.route_page(auth, stmt, page)


@router.get("/vehicles")
async def vehicles(auth: Read, page: Paging, active: str | None = None) -> Page[VehicleOut]:
    enabled = service.active_filter(active)
    stmt = select(Vehicle).order_by(Vehicle.plate, Vehicle.id)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(Vehicle.active.is_(True))
    if enabled is not None:
        stmt = stmt.where(Vehicle.active.is_(enabled))
    return await read_page(auth, stmt, VehicleOut, page)


@router.get("/transport-trips")
async def trips(
    auth: Read,
    page: Paging,
    route_id: RouteId = None,
    status: str | None = None,
    date: str | None = None,
) -> Page[TransportTripOut]:
    route_id = service.filter_value(route_id, "routeId")
    status = service.filter_value(status, "status", ("scheduled", "running", "completed", "cancelled"))
    day = service.date_filter(date)
    stmt = select(TransportTrip).order_by(TransportTrip.date.desc(), TransportTrip.id)
    if route_id is not None:
        stmt = stmt.where(TransportTrip.route_id == route_id)
    if status is not None:
        stmt = stmt.where(TransportTrip.status == status)
    if day is not None:
        stmt = stmt.where(TransportTrip.date == day)
    return await read_page(auth, stmt, TransportTripOut, page)


@router.get("/transport-trips/{trip_id}/positions")
async def positions(auth: Read, page: Paging, trip_id: str) -> Page[VehiclePositionOut]:
    if not await service.is_crew_trip(auth, trip_id) and trip_id not in await live_map.own_stops(auth):
        # Families see their own child's bus, and only while its trip runs (M52-003).
        raise not_found()
    stmt = (
        select(VehiclePosition)
        .where(VehiclePosition.trip_id == trip_id, position_retention.visible())
        .order_by(VehiclePosition.at, VehiclePosition.vehicle_id)
    )
    return await read_page(auth, stmt, VehiclePositionOut, page)


@router.get("/stop-assignments")
async def stops(
    auth: Read, page: Paging, learner_id: LearnerId = None, route_id: RouteId = None
) -> Page[StopAssignmentOut]:
    learner_id = service.filter_value(learner_id, "learnerId")
    route_id = service.filter_value(route_id, "routeId")
    # Those who ride today come before those who left.
    stmt = select(StopAssignment).order_by(StopAssignment.valid_to.desc().nulls_first(), StopAssignment.id)
    stmt = stmt.where(
        or_(
            StopAssignment.route_id.in_(service.routes_at(auth, service.MANAGE, service.RECORD)),
            StopAssignment.learner_id.in_(service.own_learners(auth)),
        )
    )
    if learner_id is not None:
        stmt = stmt.where(StopAssignment.learner_id == learner_id)
    if route_id is not None:
        stmt = stmt.where(StopAssignment.route_id == route_id)
    return await read_page(auth, stmt, StopAssignmentOut, page)


@router.get("/boarding-scans")
async def scans(
    auth: Read, page: Paging, trip_id: TripId = None, learner_id: LearnerId = None
) -> Page[BoardingScanOut]:
    trip_id = service.filter_value(trip_id, "tripId")
    learner_id = service.filter_value(learner_id, "learnerId")
    stmt = select(BoardingScan).order_by(BoardingScan.at.desc(), BoardingScan.id)
    stmt = stmt.where(
        or_(
            BoardingScan.trip_id.in_(service.crew_trips(auth)),
            BoardingScan.learner_id.in_(service.own_learners(auth)),
        )
    )
    if trip_id is not None:
        stmt = stmt.where(BoardingScan.trip_id == trip_id)
    if learner_id is not None:
        stmt = stmt.where(BoardingScan.learner_id == learner_id)
    return await read_page(auth, stmt, BoardingScanOut, page)


@router.get("/delay-alerts")
async def alerts(auth: Read, page: Paging, trip_id: TripId = None) -> Page[DelayAlertOut]:
    trip_id = service.filter_value(trip_id, "tripId")
    stmt = select(DelayAlert).order_by(DelayAlert.sent_at.desc(), DelayAlert.id)
    stmt = stmt.where(DelayAlert.trip_id.in_(await service.scoped_trips(auth)))
    if trip_id is not None:
        stmt = stmt.where(DelayAlert.trip_id == trip_id)
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(stmt.order_by(None).subquery()))).scalar_one()
    rows = list(await db.scalars(stmt.limit(page.page_size).offset(page.offset)))
    return Page.of(await delay_alerts.with_counts(auth, rows), total, page)


@router.get("/driver-assignments")
async def drivers(auth: Manage, page: Paging, vehicle_id: VehicleId = None) -> Page[DriverAssignmentOut]:
    vehicle_id = service.filter_value(vehicle_id, "vehicleId")
    stmt = select(DriverAssignment).order_by(DriverAssignment.id)
    if vehicle_id is not None:
        stmt = stmt.where(DriverAssignment.vehicle_id == vehicle_id)
    return await read_page(auth, stmt, DriverAssignmentOut, page)


@router.get("/route-suggestions")
async def suggestions(
    auth: Manage, page: Paging, kind: str | None = None, decision: str | None = None
) -> Page[RouteSuggestionOut]:
    kind = service.filter_value(kind, "kind", ("reorder_stops", "delay_prediction"))
    decision = service.filter_value(decision, "decision", ("pending", "accepted", "edited", "rejected"))
    stmt = select(RouteSuggestion).order_by(RouteSuggestion.created_at.desc(), RouteSuggestion.id)
    stmt = stmt.where(RouteSuggestion.route_id.in_(service.routes_at(auth, service.MANAGE)))
    if kind is not None:
        stmt = stmt.where(RouteSuggestion.kind == kind)
    if decision is not None:
        stmt = stmt.where(RouteSuggestion.decision == decision)
    return await read_page(auth, stmt, RouteSuggestionOut, page)


@router.get("/transport-trips/{trip_id}/duty")
async def trip_duty(auth: StaffManage, trip_id: str) -> duties.DutyOut:
    trip = await auth.ctx.db.get(TransportTrip, trip_id)
    if not trip:
        raise not_found()
    return await duties.settings(auth, trip)


@router.get("/bus-duties")
async def assigned(
    auth: Annotated[Authorized, Depends(require(duties.TAKE, "M52"), scope="function")], page: Paging
) -> Page[duties.Roster]:
    return await duties.roster(auth, page)


@router.get("/transport-trips/{trip_id}/leader")
async def leader_config(auth: StaffManage, trip_id: str) -> leaders.Choice:
    trip = await auth.ctx.db.get(TransportTrip, trip_id)
    if not trip:
        raise not_found()
    return await leaders.setup(auth, trip)


@router.get("/bus-leader-lists")
async def leader_lists(
    auth: Annotated[Authorized, Depends(require(leaders.LEAD, "M52"), scope="function")], page: Paging
) -> Page[leaders.ListOut]:
    return await leaders.lists(auth, page)


@router.get("/transport-trips/{trip_id}/leader-review")
async def leader_review(
    auth: Annotated[Authorized, Depends(require(duties.TAKE, "M52"), scope="function")], trip_id: str, page: Paging
) -> Page[leaders.Pending]:
    trip = await auth.ctx.db.get(TransportTrip, trip_id)
    if not trip:
        raise not_found()
    rows = await leaders.review(auth, trip)
    return Page.of(rows[page.offset : page.offset + page.page_size], len(rows), page)


@router.get("/bus-crew-reports")
async def reports(auth: StaffManage, page: Paging) -> Page[crew.Alert]:
    return await crew.inbox(auth, page)


@router.get("/transport-trips/{trip_id}/clearance")
async def clearance_status(
    auth: Annotated[Authorized, Depends(require(duties.TAKE, "M52"), scope="function")], trip_id: str
) -> clearance.Summary:
    trip = await auth.ctx.db.get(TransportTrip, trip_id)
    if not trip:
        raise not_found()
    return await clearance.check(auth, trip, datetime.now(UTC))


@router.get("/bus-map")
async def bus_map(
    auth: Annotated[Authorized, Depends(require(service.READ, "M52", people_only=True), scope="function")], page: Paging
) -> Page[live_map.LiveBus]:
    return await live_map.buses(auth, page)


@router.get("/bus-messages")
async def bus_messages(
    auth: Annotated[Authorized, Depends(require(service.READ, "M52", people_only=True), scope="function")], page: Paging
) -> Page[family.BusMessage]:
    return await family.timeline(auth, page)


@router.get("/bus-pickups/{desk}")
async def get_bus_pickups(
    auth: Annotated[Authorized, Depends(require(None, "M52", people_only=True), scope="function")],
    desk: pickup.Desk,
    page: Paging,
) -> Page[pickup.Pickup]:
    return await pickup.listing(auth, desk, page)


@router.get("/transport-trips/{row_id}/breakdown")
async def breakdown(
    auth: Annotated[Authorized, Depends(require(service.MANAGE, "M52", people_only=True), scope="function")],
    row_id: str,
) -> transfer.Manifest:
    return await transfer.manifest(auth, row_id, True)


@router.get("/transport-trips/{row_id}/transfer")
async def transfer_list(
    auth: Annotated[Authorized, Depends(require(duties.TAKE, "M52", people_only=True), scope="function")], row_id: str
) -> transfer.Manifest:
    return await transfer.manifest(auth, row_id, False)


@router.get("/position-sources/{vehicle_id}")
async def sources(auth: StaffManage, vehicle_id: str) -> ps.Status:
    return await position_sources.status(auth, vehicle_id)


@router.get("/position-phones")
async def phone_trips(
    auth: Annotated[Authorized, Depends(require(duties.TAKE, "M52", people_only=True), scope="function")], page: Paging
) -> Page[ps.Phone]:
    items = await position_sources.phones(auth)
    return Page.of(items[page.offset : page.offset + page.page_size], len(items), page)
