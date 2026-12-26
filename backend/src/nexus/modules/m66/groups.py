"""M66 trip buses, small groups, append-only placements and student leader setup writes (NEX-832)."""

from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import delete, select

from nexus.core.permissions import Authorized
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m52.models import Vehicle
from nexus.modules.m56.writes import Writer
from nexus.modules.m66 import journey
from nexus.modules.m66.group_models import TripBus, TripGroup, TripPlacement
from nexus.modules.m66.groups_view import (
    build_groups_view,
    buses_in_transit,
    can_manage_groups,
    get_groups_view,
)
from nexus.modules.m66.journey_group_schemas import (
    StudentLeaderSetupIn,
    TripGroupsPlanIn,
    TripGroupsViewOut,
    TripPlacementIn,
    latest_placements,
)
from nexus.modules.m66.journey_leaders import bus_staff_ids, qualified_student
from nexus.modules.m66.models import Trip, TripStaff
from nexus.modules.m66.travel_models import TripBusDriver, TripBusPaper, TripBusStop, TripHiredBus

__all__ = ["get_groups_view", "record_placement", "save_groups_plan", "set_student_leader"]


async def _require_group_manager(auth: Authorized, trip_id: str) -> tuple[Trip, str]:
    if "\x00" in trip_id:
        raise not_found()
    trip = await auth.ctx.db.scalar(select(Trip).where(Trip.id == trip_id).with_for_update())
    if trip is None:
        raise not_found()
    allowed, active = await can_manage_groups(auth, trip)
    if not allowed or active is None:
        raise not_found()
    return trip, active


async def save_groups_plan(writer: Writer, trip_id: str, body: TripGroupsPlanIn) -> TripGroupsViewOut:
    auth = writer.auth
    db = auth.ctx.db
    trip, _ = await _require_group_manager(auth, trip_id)
    tv = (trip.id, trip.current_version)
    if (
        body.trip_version != trip.current_version
        or trip.status in ("running", "completed", "cancelled")
        or await db.scalar(
            select(TripPlacement.id).where(TripPlacement.trip_id == tv[0], TripPlacement.trip_version == tv[1]).limit(1)
        )
        is not None
        or await db.scalar(
            select(TripBusStop.id).where(TripBusStop.trip_id == tv[0], TripBusStop.trip_version == tv[1]).limit(1)
        )
        is not None
        or await db.scalar(
            select(TripBusDriver.id).where(TripBusDriver.trip_id == tv[0], TripBusDriver.trip_version == tv[1]).limit(1)
        )
        is not None
        or await db.scalar(
            select(TripHiredBus.id).where(TripHiredBus.trip_id == tv[0], TripHiredBus.trip_version == tv[1]).limit(1)
        )
        is not None
        or await db.scalar(
            select(TripBusPaper.id).where(TripBusPaper.trip_id == tv[0], TripBusPaper.trip_version == tv[1]).limit(1)
        )
        is not None
    ):
        raise conflict()
    staff_set = {
        trip.leader_staff_profile_id,
        *await db.scalars(select(TripStaff.staff_profile_id).where(TripStaff.trip_id == trip.id)),
    }
    if any(g.staff_profile_id not in staff_set for g in body.groups):
        raise conflict()
    for b in body.buses:
        if b.vehicle_id is not None:
            veh = await db.scalar(select(Vehicle).where(Vehicle.id == b.vehicle_id))
            if veh is None:
                raise not_found()
            if b.seats > veh.seats:
                raise conflict()
    await db.execute(delete(TripGroup).where(TripGroup.trip_id == tv[0], TripGroup.trip_version == tv[1]))
    await db.execute(delete(TripBus).where(TripBus.trip_id == tv[0], TripBus.trip_version == tv[1]))
    bus_rows = [
        TripBus(
            id=f"trip-bus-{uuid4()}",
            tenant_id=trip.tenant_id,
            trip_id=trip.id,
            trip_version=trip.current_version,
            position=i,
            label=b.label,
            seats=b.seats,
            vehicle_id=b.vehicle_id,
            student_leader_learner_id=None,
            student_leader_min_age=None,
            student_leader_active=False,
        )
        for i, b in enumerate(body.buses)
    ]
    db.add_all(bus_rows)
    await db.flush()
    db.add_all(
        [
            TripGroup(
                id=f"trip-group-{uuid4()}",
                tenant_id=trip.tenant_id,
                trip_id=trip.id,
                trip_version=trip.current_version,
                bus_id=bus_rows[g.bus_index].id,
                position=i,
                label=g.label,
                staff_profile_id=g.staff_profile_id,
            )
            for i, g in enumerate(body.groups)
        ]
    )
    await db.flush()
    await writer.audit("tripGroupsPlan", trip.id, "tripVersion", "buses", "groups")
    return await build_groups_view(auth, trip)


async def record_placement(writer: Writer, trip_id: str, body: TripPlacementIn) -> TripGroupsViewOut:
    auth = writer.auth
    db = auth.ctx.db
    trip, active_staff = await _require_group_manager(auth, trip_id)
    if body.trip_version != trip.current_version or trip.status in ("completed", "cancelled"):
        raise conflict()
    roster = {(p.kind, p.ref_id) for p in await journey.participants(auth, trip)}
    if (body.person_kind, body.person_ref_id) not in roster:
        raise conflict()
    tv = (trip.id, trip.current_version)
    bus = await db.scalar(
        select(TripBus).where(TripBus.id == body.bus_id, TripBus.trip_id == tv[0], TripBus.trip_version == tv[1])
    )
    if bus is None:
        raise conflict()
    if body.group_id is not None and (
        await db.scalar(
            select(TripGroup.id).where(
                TripGroup.id == body.group_id,
                TripGroup.trip_id == tv[0],
                TripGroup.trip_version == tv[1],
                TripGroup.bus_id == bus.id,
            )
        )
        is None
    ):
        raise conflict()
    placements = list(
        await db.scalars(
            select(TripPlacement)
            .where(TripPlacement.trip_id == tv[0], TripPlacement.trip_version == tv[1])
            .order_by(TripPlacement.effective_at, TripPlacement.id)
        )
    )
    current = latest_placements(placements)
    key = (body.person_kind, body.person_ref_id)
    leaving = {current[key].bus_id} if key in current else set()
    # A first place before the trip runs moves nobody, and without it the trip could never start (NEX-837).
    first_place = key not in current and trip.status != "running"
    if not first_place and await buses_in_transit(auth, trip, {bus.id} | leaving):
        raise conflict()
    already_on_bus = current.get(key) is not None and current[key].bus_id == bus.id
    if (
        not already_on_bus
        and sum(1 for k, pl in current.items() if k in roster and pl.bus_id == bus.id) + 1 > bus.seats
    ):
        raise conflict()
    row = TripPlacement(
        id=f"trip-placement-{uuid4()}",
        tenant_id=trip.tenant_id,
        trip_id=trip.id,
        trip_version=trip.current_version,
        person_kind=body.person_kind,
        person_ref_id=body.person_ref_id,
        bus_id=bus.id,
        group_id=body.group_id,
        effective_at=datetime.now(UTC),
        recorded_by_staff_profile_id=active_staff,
    )
    db.add(row)
    await db.flush()
    await writer.audit("tripPlacement", row.id, "tripId", "personKind", "busId", "groupId")
    return await build_groups_view(auth, trip)


async def set_student_leader(
    writer: Writer, trip_id: str, bus_id: str, body: StudentLeaderSetupIn
) -> TripGroupsViewOut:
    auth = writer.auth
    db = auth.ctx.db
    trip, _ = await _require_group_manager(auth, trip_id)
    if body.trip_version != trip.current_version or trip.status in ("completed", "cancelled"):
        raise conflict()
    bus = await db.scalar(
        select(TripBus)
        .where(TripBus.id == bus_id, TripBus.trip_id == trip.id, TripBus.trip_version == trip.current_version)
        .with_for_update()
    )
    if bus is None:
        raise not_found()
    if body.active:
        assert body.learner_id is not None and body.minimum_age is not None
        if not await bus_staff_ids(auth, trip, bus.id) or not await qualified_student(
            auth, trip, bus.id, body.learner_id, body.minimum_age, own=False
        ):
            raise conflict()
    bus.student_leader_learner_id = body.learner_id
    bus.student_leader_min_age = body.minimum_age
    bus.student_leader_active = body.active
    await db.flush()
    await writer.audit("tripBusStudentLeader", bus.id, "studentLeaderActive", "studentLeaderMinAge")
    return await build_groups_view(auth, trip)
