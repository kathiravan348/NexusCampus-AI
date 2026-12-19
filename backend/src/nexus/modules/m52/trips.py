"""Trip transitions, append-only scans and guardian counts."""

from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import Select, func, or_, select
from sqlalchemy.exc import IntegrityError

from nexus.modules.m13.models import Learner
from nexus.modules.m14.models import GuardianRelationship
from nexus.modules.m47.service import conflict
from nexus.modules.m52.models import BoardingScan, DelayAlert, StopAssignment, TransportRoute, TransportTrip
from nexus.modules.m52.schemas import (
    BoardingScanIn,
    BoardingScanOut,
    DelayAlertIn,
    DelayAlertOut,
    TripEndIn,
    TripStartIn,
)
from nexus.modules.m52.writes import Writer, require_stop
from nexus.modules.m60.writes import _constraint_name, invalid_field


async def status(writer: Writer, row: TransportTrip, data: TripStartIn | TripEndIn) -> TransportTrip:
    if row.status != ("running" if data.action == "end" else "scheduled"):
        raise conflict()
    fields: tuple[str, ...]
    if isinstance(data, TripEndIn):
        now = datetime.now(UTC)
        if row.started_at is not None and now < row.started_at:
            raise invalid_field("endedAt")
        row.status = "completed"
        row.ended_at = now
        row.delay_minutes = data.delay_minutes
        fields = ("status", "endedAt", "delayMinutes")
    elif data.action == "start":
        row.status = "running"
        row.started_at = datetime.now(UTC)
        fields = ("status", "startedAt")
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


async def scan(writer: Writer, data: BoardingScanIn) -> tuple[BoardingScan, bool]:
    db = writer.auth.ctx.db
    await writer.serialize(f"scan:{data.client_id}")

    async def saved() -> BoardingScan | None:
        existing = await db.scalar(select(BoardingScan).where(BoardingScan.client_id == data.client_id))
        if existing is not None and existing.device_id != data.device_id:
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
    if trip.status != "running" or await db.scalar(assignment) is None:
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
    return row, True


async def alert(writer: Writer, data: DelayAlertIn) -> DelayAlert:
    db = writer.auth.ctx.db
    trip = await writer.get(TransportTrip, data.trip_id, lock=True)
    if trip.status not in ("scheduled", "running"):
        raise conflict()
    persons = select(Learner.person_id).where(Learner.id.in_(valid_learners(trip)))
    recipients = await db.scalar(
        select(func.count(func.distinct(GuardianRelationship.guardian_person_id))).where(
            GuardianRelationship.learner_person_id.in_(persons)
        )
    )
    row = DelayAlert(
        id=f"delay-alert-{uuid4()}",
        tenant_id=writer.tenant_id,
        sent_at=datetime.now(UTC),
        sent_by_staff_profile_id=writer.staff_id,
        recipients=recipients or 0,
        **data.model_dump(),
    )
    db.add(row)
    fields = DelayAlertOut.model_validate(row, from_attributes=True).model_dump(by_alias=True)
    await writer.audit("delayAlert", row.id, *fields)
    return row
