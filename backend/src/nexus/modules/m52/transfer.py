"""Dispatch selects a spare. Assigned staff account for each person on the failed vehicle."""

from datetime import UTC, datetime
from uuid import uuid4

import sqlalchemy as sa

from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict, not_found, own_active_staff
from nexus.modules.m52 import duties, family, service
from nexus.modules.m52.models import BoardingScan, DriverAssignment, StopAssignment, TransportTrip, Vehicle
from nexus.modules.m52.transfer_models import Replacement, Transfer
from nexus.modules.m52.writes import Writer
from nexus.modules.m60.write_router import ClientId, RecordId, UtcInstant, WriteInput


class Spare(Contract):
    id: str
    plate: str
    driver: str


class Passenger(Contract):
    id: str
    name: str
    transferred: bool


class Manifest(Contract):
    id: str
    original: str
    replacement: str | None
    choices: list[Spare]
    riders: list[Passenger]


class Replace(WriteInput):
    assignment_id: RecordId


class Confirm(WriteInput):
    trip_id: RecordId
    learner_id: RecordId
    at: UtcInstant
    client_id: ClientId


async def boarded(auth: Authorized, trip: TransportTrip, at: datetime) -> dict[str, str]:
    marks = await auth.ctx.db.scalars(
        sa.select(BoardingScan)
        .where(BoardingScan.trip_id == trip.id, BoardingScan.at <= at)
        .order_by(BoardingScan.at, BoardingScan.id)
    )
    result = {}
    for mark in marks:
        if mark.event == "boarded":
            result[mark.learner_id] = mark.id
        if mark.event == "alighted":
            result.pop(mark.learner_id, None)
    return result


async def passengers(auth: Authorized, trip: TransportTrip, change: Replacement) -> list[Passenger]:
    db = auth.ctx.db
    expected = await boarded(auth, trip, change.at)
    taken = set(await db.scalars(sa.select(Transfer.learner_id).where(Transfer.trip_id == trip.id)))
    stmt = (
        sa.select(Learner.id, Person)
        .join(Person, Person.id == Learner.person_id)
        .where(Learner.id.in_(set(expected) | taken))
        .order_by(Learner.id)
    )
    return [
        Passenger(id=i, name=p.preferred_name or p.legal_name, transferred=i in taken)
        for i, p in await db.execute(stmt)
    ]


async def spares(auth: Authorized, trip: TransportTrip) -> list[Spare]:
    db = auth.ctx.db
    place, zone, _ = await duties.place(auth, trip, service.MANAGE)
    if not trip.taker_id or trip.status != "running" or trip.date != datetime.now(zone).date():
        return []
    assigned = set(
        await db.scalars(
            sa.select(StopAssignment.learner_id).where(
                StopAssignment.route_id == trip.route_id,
                StopAssignment.valid_from <= trip.date,
                sa.or_(StopAssignment.valid_to.is_(None), StopAssignment.valid_to >= trip.date),
            )
        )
    )
    assigned.update(await boarded(auth, trip, datetime.now(UTC)))
    busy = sa.select(TransportTrip).where(
        TransportTrip.id != trip.id, TransportTrip.status.in_(("running", "scheduled")), TransportTrip.date == trip.date
    )
    failed = (
        sa.select(Replacement.original_id)
        .join(TransportTrip, TransportTrip.id == Replacement.trip_id)
        .where(TransportTrip.date == trip.date)
    )
    busy_vehicles = busy.with_only_columns(TransportTrip.vehicle_id)
    busy_drivers = busy.with_only_columns(TransportTrip.driver_staff_profile_id).where(
        TransportTrip.driver_staff_profile_id.is_not(None)
    )
    stmt = (
        sa.select(DriverAssignment, Vehicle, Person)
        .select_from(DriverAssignment)
        .join(Vehicle, Vehicle.id == DriverAssignment.vehicle_id)
        .join(RoleProfile, RoleProfile.id == DriverAssignment.driver_staff_profile_id)
        .join(Person, Person.id == RoleProfile.person_id)
        .where(
            Vehicle.active,
            sa.or_(
                Vehicle.fitness_certificate_expires_on.is_(None), Vehicle.fitness_certificate_expires_on >= trip.date
            ),
            Vehicle.id != trip.vehicle_id,
            Vehicle.seats >= len(assigned),
            Vehicle.id.not_in(busy_vehicles),
            Vehicle.id.not_in(failed),
            RoleProfile.id.not_in(busy_drivers),
            DriverAssignment.valid_from <= trip.date,
            sa.or_(DriverAssignment.valid_to.is_(None), DriverAssignment.valid_to >= trip.date),
            RoleProfile.kind == "staff",
            RoleProfile.status == "active",
            Person.retention_state == "active",
            RoleProfile.institution_id == place.institution_id,
            sa.or_(RoleProfile.campus_id.is_(None), RoleProfile.campus_id == place.campus_id),
            RoleProfile.effective_from <= trip.date,
            sa.or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= trip.date),
        )
        .order_by(Vehicle.plate, DriverAssignment.id)
    )
    return [
        Spare(id=a.id, plate=v.plate, driver=p.preferred_name or p.legal_name) for a, v, p in await db.execute(stmt)
    ]


async def manifest(auth: Authorized, trip_id: str, manager: bool, *, at: datetime | None = None) -> Manifest:
    staff = await own_active_staff(auth)
    db = auth.ctx.db
    trip = await db.get(TransportTrip, trip_id)
    if not trip or trip.status not in ("running", "completed"):
        raise not_found()
    resource, zone, _ = await duties.place(auth, trip, service.MANAGE if manager else duties.TAKE)
    if not manager and (
        staff not in (trip.taker_id, trip.backup_id)
        or (at or datetime.now(UTC)).astimezone(zone).date() != trip.date
        or not await duties.eligible(auth, trip, resource, staff)
    ):
        raise not_found()
    change = await db.get(Replacement, trip.id)
    previous = await db.get(Vehicle, change.original_id if change else trip.vehicle_id)
    if not previous:
        raise not_found()
    return Manifest(
        id=trip.id,
        original=previous.plate,
        replacement=await db.scalar(sa.select(Vehicle.plate).where(Vehicle.id == change.vehicle_id))
        if change
        else None,
        choices=await spares(auth, trip) if manager and not change else [],
        riders=await passengers(auth, trip, change) if change else [],
    )


async def replace(writer: Writer, trip_id: str, data: Replace) -> Manifest:
    await writer.serialize("dispatch")
    db = writer.auth.ctx.db
    trip = await writer.get(TransportTrip, trip_id, lock=True)
    assignment = await db.scalar(sa.select(DriverAssignment).where(DriverAssignment.id == data.assignment_id))
    if not assignment or (await db.get(Replacement, trip_id)) is not None:
        raise conflict()
    await writer.get(Vehicle, assignment.vehicle_id, lock=True)
    if not any(s.id == assignment.id for s in await spares(writer.auth, trip)):
        raise conflict()
    row = Replacement(
        tenant_id=writer.tenant_id,
        trip_id=trip.id,
        original_id=trip.vehicle_id,
        original_driver_id=trip.driver_staff_profile_id,
        vehicle_id=assignment.vehicle_id,
        driver_id=assignment.driver_staff_profile_id,
        staff_id=writer.staff_id,
        at=datetime.now(UTC),
    )
    db.add(row)
    await db.flush()
    trip.vehicle_id = row.vehicle_id
    trip.driver_staff_profile_id = row.driver_id
    await writer.audit("busReplacement", trip.id, "vehicleId", "driverStaffProfileId")
    return await manifest(writer.auth, trip.id, True)


async def confirm(writer: Writer, data: Confirm) -> Manifest:
    await writer.serialize(f"transfer:{data.client_id}")
    db = writer.auth.ctx.db
    trip = await writer.get(TransportTrip, data.trip_id, lock=True)
    view = await manifest(writer.auth, trip.id, False, at=data.at)
    previous = await db.scalar(sa.select(Transfer).where(Transfer.client_id == data.client_id))
    if previous:
        if (previous.trip_id, previous.learner_id, previous.staff_id, previous.at) != (
            trip.id,
            data.learner_id,
            writer.staff_id,
            data.at,
        ):
            raise conflict()
        return view
    change = await db.get(Replacement, trip.id)
    if (
        not change
        or not change.at <= data.at <= datetime.now(UTC)
        or not any(r.id == data.learner_id and not r.transferred for r in view.riders)
    ):
        raise conflict()
    vehicle = await writer.get(Vehicle, change.vehicle_id)
    if sum(r.transferred for r in view.riders) >= vehicle.seats:
        raise conflict()
    row = Transfer(id=str(uuid4()), tenant_id=writer.tenant_id, staff_id=writer.staff_id, **data.model_dump())
    db.add(row)
    await writer.audit("busTransfer", row.id, "learnerId", "at")
    source = (await boarded(writer.auth, trip, change.at))[data.learner_id]
    await family.notify_transfer(writer, source)
    return await manifest(writer.auth, trip.id, False, at=data.at)
