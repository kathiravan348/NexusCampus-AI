"""M66 count points made from long-journey stops: placed in time order, kept on re-save (NEX-835)."""

from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import delete, select, update

from nexus.modules.m47.service import conflict
from nexus.modules.m56.writes import Writer
from nexus.modules.m66.group_models import TripStudentLeaderMark
from nexus.modules.m66.journey_models import TripJourneyCheckpoint, TripJourneyClearance, TripJourneyMark
from nexus.modules.m66.models import Trip
from nexus.modules.m66.movement_models import TripMissingCase, TripMissingCaseAction, TripMovement
from nexus.modules.m66.travel_models import TripBusStop
from nexus.modules.m66.travel_schemas import TripBusStopIn

PLAN_LIMIT = 100  # Positions from 100 up belong to the overnight checks.


async def _plan(writer: Writer, trip: Trip) -> list[TripJourneyCheckpoint]:
    return list(
        await writer.auth.ctx.db.scalars(
            select(TripJourneyCheckpoint)
            .where(
                TripJourneyCheckpoint.trip_id == trip.id,
                TripJourneyCheckpoint.trip_version == trip.current_version,
                TripJourneyCheckpoint.position < PLAN_LIMIT,
            )
            .order_by(TripJourneyCheckpoint.position)
        )
    )


def _insert_at(plan: list[TripJourneyCheckpoint], cleared: set[str], at: datetime) -> int:
    """Before the first later point, but never before the departure or a count that is already cleared."""
    floor = max((i + 1 for i, cp in enumerate(plan) if cp.kind == "departure" or cp.id in cleared), default=0)
    for i in range(floor, len(plan)):
        planned = plan[i].planned_at
        if (planned is not None and planned > at) or (planned is None and plan[i].kind == "return"):
            return i
    return len(plan)


async def _create(writer: Writer, trip: Trip, stop: TripBusStopIn) -> str:
    assert writer.staff_id is not None
    db = writer.auth.ctx.db
    plan = await _plan(writer, trip)
    if plan and plan[-1].position + 1 >= PLAN_LIMIT:
        raise conflict()
    cleared = set(
        await db.scalars(
            select(TripJourneyClearance.checkpoint_id).where(
                TripJourneyClearance.trip_id == trip.id, TripJourneyClearance.trip_version == trip.current_version
            )
        )
    )
    index = _insert_at(plan, cleared, stop.planned_at)
    position = plan[index].position if index < len(plan) else (plan[-1].position + 1 if plan else 0)
    # The order is unique in the database, so the last point moves first.
    for cp in reversed(plan[index:]):
        await db.execute(
            update(TripJourneyCheckpoint)
            .where(TripJourneyCheckpoint.id == cp.id)
            .values(position=cp.position + 1)
            .execution_options(synchronize_session="fetch")
        )
    row = TripJourneyCheckpoint(
        id=f"trip-checkpoint-{uuid4()}",
        tenant_id=trip.tenant_id,
        trip_id=trip.id,
        trip_version=trip.current_version,
        position=position,
        kind="stop",
        name=stop.place,
        place=stop.place,
        planned_at=stop.planned_at,
        created_by_staff_profile_id=writer.staff_id,
        created_at=datetime.now(UTC),
    )
    db.add(row)
    await db.flush()
    return row.id


async def _used(writer: Writer, checkpoint_id: str) -> bool:
    db = writer.auth.ctx.db
    for column in (
        TripBusStop.checkpoint_id,
        TripJourneyMark.checkpoint_id,
        TripJourneyClearance.checkpoint_id,
        TripStudentLeaderMark.checkpoint_id,
        TripMovement.checkpoint_id,
        TripMissingCase.checkpoint_id,
        TripMissingCase.last_confirmed_checkpoint_id,
        TripMissingCaseAction.checkpoint_id,
    ):
        if await db.scalar(select(column).where(column == checkpoint_id).limit(1)) is not None:
            return True
    return False


async def replace_stops(writer: Writer, trip: Trip, bus_id: str, stops: list[TripBusStopIn]) -> None:
    """Replace one bus's stops. An unchanged stop keeps its count point; two buses at one stop share it."""
    db = writer.auth.ctx.db
    linked = {
        (row.kind, row.place, row.planned_at): row.checkpoint_id
        for row in await db.scalars(
            select(TripBusStop).where(
                TripBusStop.trip_id == trip.id,
                TripBusStop.trip_version == trip.current_version,
                TripBusStop.checkpoint_id.is_not(None),
            )
        )
    }
    before = set(
        await db.scalars(
            select(TripBusStop.checkpoint_id).where(
                TripBusStop.bus_id == bus_id, TripBusStop.checkpoint_id.is_not(None)
            )
        )
    )
    await db.execute(delete(TripBusStop).where(TripBusStop.bus_id == bus_id))
    await db.flush()
    for i, stop in enumerate(stops):
        checkpoint_id: str | None = None
        if stop.create_checkpoint:
            key = (stop.kind, stop.place, stop.planned_at)
            checkpoint_id = linked.get(key) or await _create(writer, trip, stop)
            linked[key] = checkpoint_id
        db.add(
            TripBusStop(
                id=f"trip-bus-stop-{uuid4()}",
                tenant_id=trip.tenant_id,
                trip_id=trip.id,
                trip_version=trip.current_version,
                bus_id=bus_id,
                position=i,
                kind=stop.kind,
                place=stop.place,
                planned_at=stop.planned_at,
                minutes=stop.minutes,
                checkpoint_id=checkpoint_id,
            )
        )
    await db.flush()
    for checkpoint_id in before:
        # A point that already holds a count or a movement stays in the plan.
        if checkpoint_id is not None and not await _used(writer, checkpoint_id):
            await db.execute(delete(TripJourneyCheckpoint).where(TripJourneyCheckpoint.id == checkpoint_id))


async def release_links(writer: Writer, trip: Trip) -> dict[str, tuple[str, str, datetime | None]]:
    """Unlink stops before the journey plan is rewritten; returns what each stop pointed at."""
    db = writer.auth.ctx.db
    rows = await db.execute(
        select(
            TripBusStop.id, TripJourneyCheckpoint.kind, TripJourneyCheckpoint.place, TripJourneyCheckpoint.planned_at
        )
        .join(TripJourneyCheckpoint, TripJourneyCheckpoint.id == TripBusStop.checkpoint_id)
        .where(TripBusStop.trip_id == trip.id, TripBusStop.trip_version == trip.current_version)
    )
    held = {stop_id: (kind, place, planned_at) for stop_id, kind, place, planned_at in rows}
    if held:
        await db.execute(update(TripBusStop).where(TripBusStop.id.in_(held)).values(checkpoint_id=None))
    return held


async def restore_links(writer: Writer, trip: Trip, held: dict[str, tuple[str, str, datetime | None]]) -> None:
    """Point each stop at the same count point in the new plan; a removed point leaves the stop alone."""
    if not held:
        return
    points = {(cp.kind, cp.place, cp.planned_at): cp.id for cp in await _plan(writer, trip)}
    for stop_id, key in held.items():
        if key in points:
            await writer.auth.ctx.db.execute(
                update(TripBusStop).where(TripBusStop.id == stop_id).values(checkpoint_id=points[key])
            )
