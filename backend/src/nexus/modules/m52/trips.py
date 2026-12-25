"""Trip transitions and append-only scans, both safe to replay from a device."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

from sqlalchemy import Select, or_, select
from sqlalchemy.exc import IntegrityError

from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict
from nexus.modules.m52 import family
from nexus.modules.m52.crew import Report
from nexus.modules.m52.models import BoardingScan, StopAssignment, TransportRoute, TransportTrip
from nexus.modules.m52.schemas import BoardingScanIn, BoardingScanOut, TripCancelIn, TripEndIn, TripStartIn
from nexus.modules.m52.writes import Writer, require_stop
from nexus.modules.m60.writes import _constraint_name, invalid_field


async def _replayed(writer: Writer, row: TransportTrip, data: TripStartIn | TripEndIn) -> bool:
    """True when this very start or end is stored already; the client id of anything else is a conflict (D279)."""
    await writer.serialize(f"trip:{data.action}:{data.client_id}")
    ending = data.action == "end"
    column = TransportTrip.ended_client_id if ending else TransportTrip.started_client_id
    stored = await writer.auth.ctx.db.scalar(select(TransportTrip.id).where(column == data.client_id))
    if stored is None:
        return False
    staff = row.ended_by_staff_profile_id if ending else row.started_by_staff_profile_id
    device = row.ended_device_id if ending else row.started_device_id
    if stored != row.id or staff != writer.staff_id or device != data.device_id:
        raise conflict()
    return True


async def status(writer: Writer, row: TransportTrip, data: TripStartIn | TripEndIn | TripCancelIn) -> TransportTrip:
    if not isinstance(data, TripCancelIn) and await _replayed(writer, row, data):
        return row
    if row.status != ("running" if data.action == "end" else "scheduled"):
        raise conflict()
    fields: tuple[str, ...]
    if isinstance(data, TripEndIn):
        # The device's own time of the tap, but never in the future or before the start.
        ended = min(data.at, datetime.now(UTC))
        row.ended_at = ended if row.started_at is None else max(ended, row.started_at)
        row.status = "completed"
        row.delay_minutes = data.delay_minutes
        row.ended_client_id = data.client_id
        row.ended_device_id = data.device_id
        row.ended_by_staff_profile_id = writer.staff_id
        fields = ("status", "endedAt", "delayMinutes", "endedClientId", "endedByStaffProfileId")
    elif isinstance(data, TripStartIn):
        latest = await writer.auth.ctx.db.scalar(
            select(Report.kind)
            .where(Report.trip_id == row.id, Report.vehicle_id == row.vehicle_id, Report.kind != "sos")
            .order_by(Report.at.desc())
            .limit(1)
        )
        if latest == "defect":
            raise conflict()
        if data.at.date() < row.date - timedelta(days=1):
            raise invalid_field("at")
        row.started_at = min(data.at, datetime.now(UTC))
        row.status = "running"
        row.started_client_id = data.client_id
        row.started_device_id = data.device_id
        row.started_by_staff_profile_id = writer.staff_id
        fields = ("status", "startedAt", "startedClientId", "startedByStaffProfileId")
    else:
        row.status = "cancelled"
        fields = ("status",)
    await writer.audit("transportTrip", row.id, *fields)
    return row


def valid_learners(trip: TransportTrip) -> Select[str]:
    return select(StopAssignment.learner_id).where(
        StopAssignment.route_id == trip.route_id,
        StopAssignment.valid_from <= trip.date,
        or_(StopAssignment.valid_to.is_(None), StopAssignment.valid_to >= trip.date),
    )


def _takes_scan(trip: TransportTrip, at: datetime) -> bool:
    """A scan taken during the trip is kept even when it arrives after the trip was ended (D279)."""
    if trip.status == "running":
        return True
    return trip.started_at is not None and trip.ended_at is not None and trip.started_at <= at <= trip.ended_at


async def scan(writer: Writer, data: BoardingScanIn) -> tuple[BoardingScan, bool]:
    db = writer.auth.ctx.db
    await writer.serialize(f"scan:{data.client_id}")

    async def saved() -> BoardingScan | None:
        existing = await db.scalar(select(BoardingScan).where(BoardingScan.client_id == data.client_id))
        if existing is not None and (
            existing.device_id != data.device_id
            or existing.recorded_by_staff_profile_id != writer.staff_id
            or existing.trip_id != data.trip_id
            or existing.learner_id != data.learner_id
            or existing.event != data.event
            or existing.stop_id != data.stop_id
        ):
            raise conflict()
        return existing

    existing = await saved()
    if existing is not None:
        return existing, False
    trip = await writer.get(TransportTrip, data.trip_id, lock=True)
    route = await writer.get(TransportRoute, trip.route_id, lock=True)
    await writer.get(Learner, data.learner_id)
    await require_stop(writer, route.id, data.stop_id)
    assignment = valid_learners(trip).where(StopAssignment.learner_id == data.learner_id).limit(1)
    if not _takes_scan(trip, data.at) or await db.scalar(assignment) is None:
        raise conflict()
    if trip.taker_id is not None:
        # The locked trip serializes all devices, including the legacy manager scan route.
        events = set(
            await db.scalars(
                select(BoardingScan.event).where(
                    BoardingScan.trip_id == trip.id, BoardingScan.learner_id == data.learner_id
                )
            )
        )
        if data.event in events or "absent" in events or (data.event == "absent" and events):
            raise conflict()
    row = BoardingScan(
        id=f"boarding-scan-{uuid4()}",
        tenant_id=writer.tenant_id,
        recorded_by_staff_profile_id=writer.staff_id,
        **data.model_dump(),
    )
    try:
        async with db.begin_nested():
            db.add(row)
            await db.flush()
    except IntegrityError as exc:
        if _constraint_name(exc) == "uq_boarding_scans_tenant_client_id":
            existing = await saved()
            if existing is not None:
                return existing, False
        raise
    fields = BoardingScanOut.model_validate(row, from_attributes=True).model_dump(by_alias=True)
    await writer.audit("boardingScan", row.id, *fields)
    await family.notify(writer, row)
    return row, True
