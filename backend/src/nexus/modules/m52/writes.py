"""Transport catalogue writes and metadata-only audit."""

from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Campus
from nexus.modules.m01.places import allowed_at, campuses_at
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m52.models import (
    DriverAssignment,
    RouteStop,
    RouteSuggestion,
    StopAssignment,
    TransportRoute,
    TransportTrip,
    Vehicle,
)
from nexus.modules.m52.schemas import (
    DecisionIn,
    DriverAssignmentOut,
    DriverIn,
    RouteIn,
    StopAssignmentIn,
    StopAssignmentOut,
    TransportRouteOut,
    VehicleIn,
    VehicleOut,
)
from nexus.modules.m52.service import MANAGE, RECORD, route_out, routes_at
from nexus.modules.m56.writes import Writer as AuditWriter
from nexus.modules.m60.service import tenant_today
from nexus.modules.m60.writes import _constraint_name, invalid_field


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    permission: str
    staff_id: str

    @property
    def tenant_id(self) -> str:
        return self.auth.ctx.tenant.tenant_id

    async def audit(self, target: str, row_id: str, *fields: str) -> None:
        await AuditWriter(self.auth, self.permission, self.staff_id).audit(target, row_id, *fields)

    async def get[
        Row: (Campus, Learner, RoleProfile, TransportRoute, Vehicle, StopAssignment, RouteSuggestion, TransportTrip)
    ](self, model: type[Row], row_id: str, *, lock: bool = False) -> Row:
        if "\x00" in row_id:
            raise not_found()
        stmt = select(model).where(model.id == row_id)
        # A route, and what hangs on it, belongs to a campus; elsewhere it answers as unknown. Vehicles are shared.
        # Bus duty, student leaders and families are checked against the trip itself.
        if self.permission in (MANAGE, RECORD):
            if model is Campus:
                stmt = stmt.where(Campus.id.in_(campuses_at(self.auth, self.permission)))
            elif model is TransportRoute:
                stmt = stmt.where(TransportRoute.id.in_(routes_at(self.auth, self.permission)))
            for known in (StopAssignment, RouteSuggestion, TransportTrip):
                if model is known:
                    stmt = stmt.where(known.route_id.in_(routes_at(self.auth, self.permission)))
        if lock:
            stmt = stmt.with_for_update().execution_options(populate_existing=True)
        row = await self.auth.ctx.db.scalar(stmt)
        if row is None:
            raise not_found()
        return row

    async def serialize(self, scope: str) -> None:
        lock = select(func.pg_advisory_xact_lock(func.hashtextextended(f"m52:{self.tenant_id}:{scope}", 0)))
        await self.auth.ctx.db.execute(lock)


async def save_route(writer: Writer, data: RouteIn, old: TransportRoute | None) -> TransportRouteOut:
    db = writer.auth.ctx.db
    await writer.get(Campus, data.campus_id)
    duplicate = select(TransportRoute.id).where(TransportRoute.code == data.code)
    if old is not None:
        duplicate = duplicate.where(TransportRoute.id != old.id)
    if await db.scalar(duplicate) is not None:
        raise conflict()
    row = old or TransportRoute(id=f"route-{uuid4()}", tenant_id=writer.tenant_id)
    existing = {stop.id: stop for stop in await db.scalars(select(RouteStop).where(RouteStop.route_id == row.id))}
    removed = set(existing) - {stop.id for stop in data.stops}
    assigned = (
        select(StopAssignment.id).where(StopAssignment.route_id == row.id, StopAssignment.stop_id.in_(removed)).limit(1)
    )
    if removed and await db.scalar(assigned) is not None:
        raise conflict()
    try:
        async with db.begin_nested():
            for name, value in data.model_dump(exclude={"stops"}).items():
                setattr(row, name, value)
            if old is None:
                db.add(row)
            await db.flush()
            for stop_id in removed:
                await db.delete(existing[stop_id])
            for stop in data.stops:
                target = existing.get(stop.id)
                if target is None:
                    target = RouteStop(id=stop.id, tenant_id=writer.tenant_id, route_id=row.id)
                    db.add(target)
                target.stop_order = stop.order
                target.name = stop.name
                target.scheduled_time = stop.scheduled_time
                target.latitude = stop.latitude
                target.longitude = stop.longitude
            await db.flush()
    except IntegrityError as exc:
        if _constraint_name(exc) in (
            "uq_transport_routes_tenant_code",
            "fk_stop_assignments_route_stop_tenant",
        ):
            raise conflict() from None
        raise
    result = await route_out(writer.auth, row)
    fields = result.model_dump(by_alias=True) if old is None else data.model_dump(by_alias=True)
    await writer.audit("transportRoute", row.id, *fields)
    return result


async def save_vehicle(writer: Writer, data: VehicleIn, old: Vehicle | None) -> Vehicle:
    db = writer.auth.ctx.db
    duplicate = select(Vehicle.id).where(Vehicle.plate == data.plate)
    if old is not None:
        duplicate = duplicate.where(Vehicle.id != old.id)
    if await db.scalar(duplicate) is not None:
        raise conflict()
    row = old or Vehicle(id=f"vehicle-{uuid4()}", tenant_id=writer.tenant_id)
    try:
        async with db.begin_nested():
            for name, value in data.model_dump().items():
                setattr(row, name, value)
            if old is None:
                db.add(row)
            await db.flush()
    except IntegrityError as exc:
        if _constraint_name(exc) == "uq_vehicles_tenant_plate":
            raise conflict() from None
        raise
    fields = (
        VehicleOut.model_validate(row, from_attributes=True).model_dump(by_alias=True)
        if old is None
        else data.model_dump(by_alias=True)
    )
    await writer.audit("vehicle", row.id, *fields)
    return row


async def add_driver(writer: Writer, data: DriverIn) -> DriverAssignment:
    await writer.get(Vehicle, data.vehicle_id)
    today = await tenant_today(writer.auth)
    for staff_id in (data.driver_staff_profile_id, data.attendant_staff_profile_id):
        if staff_id is None:
            continue
        staff = await writer.get(RoleProfile, staff_id)
        if staff.kind != "staff":
            raise not_found()
        if (
            staff.status != "active"
            or staff.effective_from > today
            or (staff.effective_to is not None and staff.effective_to < today)
        ):
            raise conflict()
    row = DriverAssignment(id=f"driver-assignment-{uuid4()}", tenant_id=writer.tenant_id, **data.model_dump())
    writer.auth.ctx.db.add(row)
    fields = DriverAssignmentOut.model_validate(row, from_attributes=True).model_dump(by_alias=True)
    await writer.audit("driverAssignment", row.id, *fields)
    return row


async def require_stop(writer: Writer, route_id: str, stop_id: str) -> None:
    stmt = select(RouteStop.id).where(RouteStop.route_id == route_id, RouteStop.id == stop_id)
    if await writer.auth.ctx.db.scalar(stmt) is None:
        raise not_found()


async def add_stop(writer: Writer, data: StopAssignmentIn) -> StopAssignment:
    db = writer.auth.ctx.db
    learner = await writer.get(Learner, data.learner_id)
    if not await allowed_at(writer.auth, writer.permission, learner.institution_id, learner.campus_id):
        raise not_found()
    await writer.serialize(f"learner:{data.learner_id}")
    route = await writer.get(TransportRoute, data.route_id, lock=True)
    await require_stop(writer, route.id, data.stop_id)
    overlapping = select(StopAssignment.id).where(
        StopAssignment.learner_id == data.learner_id, StopAssignment.valid_to.is_(None)
    )
    if data.valid_to is not None:
        overlapping = overlapping.where(StopAssignment.valid_from <= data.valid_to)
    if not route.active or await db.scalar(overlapping.limit(1)) is not None:
        raise conflict()
    row = StopAssignment(
        id=f"stop-assignment-{uuid4()}", tenant_id=writer.tenant_id, created_at=datetime.now(UTC), **data.model_dump()
    )
    db.add(row)
    fields = StopAssignmentOut.model_validate(row, from_attributes=True).model_dump(by_alias=True)
    await writer.audit("stopAssignment", row.id, *fields)
    return row


async def end_stop(writer: Writer, row: StopAssignment) -> StopAssignment:
    today = await tenant_today(writer.auth)
    if row.valid_to is not None or today < row.valid_from:
        raise conflict()
    row.valid_to = today
    await writer.audit("stopAssignment", row.id, "validTo")
    return row


async def decide(writer: Writer, row: RouteSuggestion, data: DecisionIn) -> RouteSuggestion:
    now = datetime.now(UTC)
    if now < row.created_at:
        raise invalid_field("decidedAt")
    row.decision = data.decision
    row.decided_at = now
    row.decided_by_staff_profile_id = writer.staff_id
    await writer.audit("routeSuggestion", row.id, "decision", "decidedAt", "decidedByStaffProfileId")
    return row
