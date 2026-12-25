"""M52 writes with staff guard, idempotency and L3 device replay."""

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from hashlib import sha256
from json import JSONDecodeError, loads
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import Authorized, guard_of, require
from nexus.modules.m47.service import conflict, own_active_staff
from nexus.modules.m52 import alerts, clearance, crew, daily, duties, leaders, pickup, service, transfer, trips, writes
from nexus.modules.m52.models import RouteSuggestion, StopAssignment, TransportRoute, TransportTrip, Vehicle
from nexus.modules.m52.schemas import (
    BoardingScanIn,
    BoardingScanOut,
    DecisionIn,
    DelayAlertIn,
    DelayAlertOut,
    DriverAssignmentOut,
    DriverIn,
    RouteIn,
    RouteSuggestionOut,
    StopAssignmentIn,
    StopAssignmentOut,
    TransportRouteOut,
    TransportTripOut,
    TripCancelIn,
    TripEndIn,
    TripStartIn,
    VehicleIn,
    VehicleOut,
)
from nexus.modules.m60.write_router import _parse
from nexus.modules.m60.writes import invalid_field

router = APIRouter(prefix="/api/v1", tags=["m52"])
_HEADER = idempotency.HEADER.lower().encode()


def _guard(permission: str) -> Callable[..., AsyncIterator[writes.Writer]]:
    guard = require(permission, "M52")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[writes.Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                staff_id = await own_active_staff(auth)
                yield writes.Writer(auth, permission, staff_id)
        except SQLAlchemyError:
            raise ApiError(500, "internal", "Could not save the transport record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manager = Annotated[writes.Writer, Depends(_guard(service.MANAGE), scope="function")]
Recorder = Annotated[writes.Writer, Depends(_guard(service.RECORD), scope="function")]


async def _claim(writer: writes.Writer, request: Request) -> None:
    raw_key = request.headers.get(idempotency.HEADER, "").strip()
    if not raw_key:
        raise invalid_field("Idempotency-Key")
    idempotency.check_key(raw_key)
    ctx = writer.auth.ctx
    scope = ("M52", ctx.tenant.tenant_id, ctx.user_id, request.method, request.url.path, raw_key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    scoped = Request({**request.scope, "headers": headers}, receive)
    await idempotency.claim(ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M52")


@router.post("/transport-trips", status_code=201)
async def schedule(writer: Manager, request: Request) -> daily.ScheduleOut:
    await _claim(writer, request)
    return await daily.schedule(writer, _parse(daily.ScheduleIn, await request.body()))


@router.post("/transport-routes", status_code=201)
async def create_route(writer: Manager, request: Request) -> TransportRouteOut:
    await _claim(writer, request)
    return await writes.save_route(writer, _parse(RouteIn, await request.body()), None)


@router.patch("/transport-routes/{row_id}")
async def patch_route(writer: Manager, request: Request, row_id: str) -> TransportRouteOut:
    await _claim(writer, request)
    row = await writer.get(TransportRoute, row_id, lock=True)
    return await writes.save_route(writer, _parse(RouteIn, await request.body()), row)


@router.post("/vehicles", status_code=201)
async def create_vehicle(writer: Manager, request: Request) -> VehicleOut:
    await _claim(writer, request)
    row = await writes.save_vehicle(writer, _parse(VehicleIn, await request.body()), None)
    return VehicleOut.model_validate(row, from_attributes=True)


@router.patch("/vehicles/{row_id}")
async def patch_vehicle(writer: Manager, request: Request, row_id: str) -> VehicleOut:
    await _claim(writer, request)
    old = await writer.get(Vehicle, row_id, lock=True)
    row = await writes.save_vehicle(writer, _parse(VehicleIn, await request.body()), old)
    return VehicleOut.model_validate(row, from_attributes=True)


@router.post("/driver-assignments", status_code=201)
async def create_driver(writer: Manager, request: Request) -> DriverAssignmentOut:
    await _claim(writer, request)
    row = await writes.add_driver(writer, _parse(DriverIn, await request.body()))
    return DriverAssignmentOut.model_validate(row, from_attributes=True)


@router.post("/stop-assignments", status_code=201)
async def create_stop(writer: Manager, request: Request) -> StopAssignmentOut:
    await _claim(writer, request)
    row = await writes.add_stop(writer, _parse(StopAssignmentIn, await request.body()))
    return StopAssignmentOut.model_validate(row, from_attributes=True)


@router.post("/stop-assignments/{row_id}/end")
async def end_stop(writer: Manager, request: Request, row_id: str) -> StopAssignmentOut:
    await _claim(writer, request)
    row = await writer.get(StopAssignment, row_id, lock=True)
    return StopAssignmentOut.model_validate(await writes.end_stop(writer, row), from_attributes=True)


@router.post("/route-suggestions/{row_id}/decide")
async def decide(writer: Manager, request: Request, row_id: str) -> RouteSuggestionOut:
    await _claim(writer, request)
    row = await writer.get(RouteSuggestion, row_id, lock=True)
    if row.decision != "pending":
        raise conflict()
    row = await writes.decide(writer, row, _parse(DecisionIn, await request.body()))
    return RouteSuggestionOut.model_validate(row, from_attributes=True)


def _trip_status(body: bytes) -> TripStartIn | TripEndIn | TripCancelIn:
    try:
        raw = loads(body)
    except (JSONDecodeError, UnicodeDecodeError):
        raise invalid_field("body") from None
    if not isinstance(raw, dict):
        raise invalid_field("body")
    if raw.get("action") == "end":
        return _parse(TripEndIn, body)
    if raw.get("action") == "start":
        return _parse(TripStartIn, body)
    if raw.get("action") == "cancel":
        return _parse(TripCancelIn, body)
    raise invalid_field("action")


@router.post("/transport-trips/{row_id}/status")
async def trip_status(writer: Manager, request: Request, row_id: str) -> TransportTripOut:
    await _claim(writer, request)
    row = await writer.get(TransportTrip, row_id, lock=True)
    action = _trip_status(await request.body())
    return TransportTripOut.model_validate(await trips.status(writer, row, action), from_attributes=True)


@router.post("/boarding-scans", status_code=201)
async def scan(writer: Recorder, request: Request, response: Response) -> BoardingScanOut:
    row, created = await trips.scan(writer, _parse(BoardingScanIn, await request.body()))
    if not created:
        response.status_code = 200
    return BoardingScanOut.model_validate(row, from_attributes=True)


@router.post("/delay-alerts", status_code=201)
async def alert(writer: Manager, request: Request) -> DelayAlertOut:
    await _claim(writer, request)
    return await alerts.alert(writer, _parse(DelayAlertIn, await request.body()))


@router.post("/transport-trips/{row_id}/duty")
async def set_duty(writer: Manager, request: Request, row_id: str) -> duties.DutyOut:
    await _claim(writer, request)
    trip = await writer.get(TransportTrip, row_id, lock=True)
    result = await duties.settings(writer.auth, trip, _parse(duties.DutyIn, await request.body()))
    await writer.audit("transportTrip", row_id, "takerId", "backupId", "dispatchPhone")
    return result


@router.post("/bus-duty-scans", status_code=201)
async def duty_scan(
    writer: Annotated[writes.Writer, Depends(_guard(duties.TAKE), scope="function")],
    request: Request,
    response: Response,
) -> BoardingScanOut:
    data = _parse(BoardingScanIn, await request.body())
    await duties.check_scan(writer, data)
    row, created = await trips.scan(writer, data)
    if not created:
        response.status_code = 200
    return BoardingScanOut.model_validate(row, from_attributes=True)


@router.post("/transport-trips/{row_id}/leader")
async def leader_config(writer: Manager, request: Request, row_id: str) -> leaders.Choice:
    await _claim(writer, request)
    trip = await writer.get(TransportTrip, row_id, lock=True)
    result = await leaders.setup(writer.auth, trip, _parse(leaders.Setup, await request.body()))
    await writer.audit("transportTrip", row_id, "leaderId", "minimumAge")
    return result


@router.post("/bus-leader-marks")
async def leader_mark(
    auth: Annotated[Authorized, Depends(require(leaders.LEAD, "M52", replay_from_handler=True), scope="function")],
    request: Request,
) -> leaders.ResponseId:
    return await leaders.propose(auth, _parse(leaders.Proposed, await request.body()))


@router.post("/bus-leader-marks/{row_id}/confirm")
async def confirm_leader_mark(
    writer: Annotated[writes.Writer, Depends(_guard(duties.TAKE), scope="function")], request: Request, row_id: str
) -> leaders.ResponseId:
    await _claim(writer, request)
    return await leaders.confirm(writer, row_id, _parse(leaders.Confirm, await request.body()))


@router.post("/bus-crew-reports")
async def report(
    writer: Annotated[writes.Writer, Depends(_guard(duties.TAKE), scope="function")], request: Request
) -> crew.Receipt:
    return await crew.send(writer, _parse(crew.CrewIn, await request.body()))


@router.post("/bus-crew-reports/{row_id}/acknowledge")
async def acknowledge(writer: Manager, row_id: str, request: Request) -> crew.Receipt:
    await _claim(writer, request)
    return await crew.acknowledge(writer, row_id)


@router.post("/bus-inspections")
async def inspect_trip(
    writer: Annotated[writes.Writer, Depends(_guard(duties.TAKE), scope="function")], request: Request
) -> clearance.Summary:
    return await clearance.inspect(writer, _parse(clearance.Inspect, await request.body()))


@router.post("/bus-pickups/{desk}")
async def post_bus_pickups(
    auth: Annotated[Authorized, Depends(require(None, "M52", people_only=True), scope="function")],
    desk: pickup.Desk,
    request: Request,
) -> pickup.Pickup:
    if not auth.grants.has(pickup.RIGHTS[desk]):
        raise ApiError(403, "forbidden", "Your role does not allow this.")
    return await pickup.record(auth, desk, _parse(pickup.Choice, await request.body()))


@router.post("/transport-trips/{row_id}/breakdown")
async def replace_bus(writer: Manager, row_id: str, request: Request) -> transfer.Manifest:
    await _claim(writer, request)
    return await transfer.replace(writer, row_id, _parse(transfer.Replace, await request.body()))


@router.post("/bus-transfers")
async def confirm_transfer(
    writer: Annotated[writes.Writer, Depends(_guard(duties.TAKE), scope="function")], request: Request
) -> transfer.Manifest:
    return await transfer.confirm(writer, _parse(transfer.Confirm, await request.body()))
