"""Trip-only delegated lists. A staff confirmation creates the official scan."""

import json
from datetime import UTC, datetime
from typing import Literal
from uuid import uuid4

from pydantic import Field
from sqlalchemy import or_, select

from nexus.core.errors import ApiError
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict, not_found, own_active_staff
from nexus.modules.m52 import duties, trips
from nexus.modules.m52.leader_models import LeaderMark
from nexus.modules.m52.models import TransportTrip
from nexus.modules.m52.schemas import BoardingScanIn
from nexus.modules.m52.service import MANAGE
from nexus.modules.m52.writes import Writer
from nexus.modules.m60.write_router import ClientId, RecordId, UtcInstant, WriteInput

LEAD = "m52.leader.mark"


class Setup(WriteInput):
    leader_id: RecordId | None
    minimum_age: int | None = Field(ge=1, le=99)


class Choice(Contract):
    id: str
    leader_id: str | None
    minimum_age: int | None
    candidates: list[duties.Candidate]


class Entry(Contract):
    id: str
    name: str
    stop: str
    events: list[str]


class ListOut(Contract):
    id: str
    date: str
    riders: list[Entry]


class Proposed(WriteInput):
    trip_id: RecordId
    rider_id: RecordId
    event: Literal["boarded", "alighted"]
    at: UtcInstant
    client_id: ClientId


class Pending(Contract):
    id: str
    name: str
    event: str


class ResponseId(Contract):
    id: str


class Confirm(WriteInput):
    device_id: RecordId


async def qualified(auth: Authorized, trip: TransportTrip, learner_id: str, age: int, own: bool) -> bool:
    stmt = (
        select(Person.date_of_birth)
        .select_from(Learner)
        .join(Person, Person.id == Learner.person_id)
        .join(RoleProfile, RoleProfile.id == Learner.role_profile_id)
        .where(
            Learner.id == learner_id,
            Learner.id.in_(trips.valid_learners(trip)),
            Learner.status == "enrolled",
            Learner.retention_state == "active",
            Person.retention_state == "active",
            RoleProfile.kind == "learner",
            RoleProfile.status == "active",
            RoleProfile.effective_from <= trip.date,
            or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= trip.date),
        )
    )
    if own:
        stmt = stmt.where(Person.id == auth.ctx.person_id)
    born = await auth.ctx.db.scalar(stmt)
    day = trip.date
    return born is not None and day.year - born.year - ((day.month, day.day) < (born.month, born.day)) >= age


async def setup(auth: Authorized, trip: TransportTrip, change: Setup | None = None) -> Choice:
    await own_active_staff(auth)
    await duties.place(auth, trip, MANAGE)
    if change:
        if trip.status not in ("scheduled", "running") or (change.leader_id is None) != (change.minimum_age is None):
            raise conflict()
        if (
            change.leader_id
            and change.minimum_age
            and (not trip.taker_id or not await qualified(auth, trip, change.leader_id, change.minimum_age, False))
        ):
            raise conflict()
        trip.leader_id = change.leader_id
        trip.leader_age = change.minimum_age
    candidates = [duties.Candidate(id=r.learner_id, name=r.name) for r in await duties.riders(auth, trip)]
    return Choice(id=trip.id, leader_id=trip.leader_id, minimum_age=trip.leader_age, candidates=candidates)


async def access(auth: Authorized, trip: TransportTrip, at: datetime) -> str:
    _, zone, _ = await duties.place(auth, trip, LEAD)
    if (
        not trip.leader_id
        or not trip.leader_age
        or not trip.taker_id
        or trip.status != "running"
        or at.astimezone(zone).date() != trip.date
        or not trip.started_at
        or at < trip.started_at
        or at > datetime.now(UTC)
        or not await qualified(auth, trip, trip.leader_id, trip.leader_age, True)
    ):
        raise not_found()
    return trip.leader_id


async def lists(auth: Authorized, page: PageQuery) -> Page[ListOut]:
    db = auth.ctx.db
    own = select(Learner.id).where(Learner.person_id == auth.ctx.person_id)
    rows = []
    stmt = (
        select(TransportTrip)
        .where(TransportTrip.leader_id.in_(own), TransportTrip.status == "running")
        .order_by(TransportTrip.id)
    )
    for trip in await db.scalars(stmt):
        try:
            await access(auth, trip, datetime.now(UTC))
        except ApiError as error:
            if error.status != 404:
                raise
            continue
        proposed = list(await db.scalars(select(LeaderMark).where(LeaderMark.trip_id == trip.id)))
        entries = []
        for rider in await duties.riders(auth, trip):
            events = {m.event for m in proposed if m.rider_id == rider.learner_id}
            events.update(m.event for m in rider.marks if m.event != "absent")
            entries.append(Entry(id=rider.learner_id, name=rider.name, stop=rider.stop, events=sorted(events)))
        rows.append(ListOut(id=trip.id, date=trip.date.isoformat(), riders=entries))
    return Page.of(rows[page.offset : page.offset + page.page_size], len(rows), page)


async def propose(auth: Authorized, data: Proposed) -> ResponseId:
    writer = Writer(auth, LEAD, "")
    await writer.serialize(f"leader:{data.client_id}")
    trip = await writer.get(TransportTrip, data.trip_id, lock=True)
    leader = await access(auth, trip, data.at)
    db = auth.ctx.db
    existing = await db.scalar(select(LeaderMark).where(LeaderMark.client_id == data.client_id))
    if existing:
        if (existing.trip_id, existing.leader_id, existing.rider_id, existing.event) != (
            trip.id,
            leader,
            data.rider_id,
            data.event,
        ):
            raise conflict()
        return ResponseId(id=existing.id)
    rider = next((r for r in await duties.riders(auth, trip) if r.learner_id == data.rider_id), None)
    if not rider:
        raise not_found()
    if any(m.event in (data.event, "absent") for m in rider.marks) or await db.scalar(
        select(LeaderMark.id).where(
            LeaderMark.trip_id == trip.id, LeaderMark.rider_id == data.rider_id, LeaderMark.event == data.event
        )
    ):
        raise conflict()
    mark = LeaderMark(
        id=str(uuid4()), tenant_id=writer.tenant_id, leader_id=leader, stop_id=rider.stop_id, **data.model_dump()
    )
    db.add(mark)
    await writer.audit("busLeaderMark", mark.id, "event", "at")
    return ResponseId(id=mark.id)


async def review(auth: Authorized, trip: TransportTrip) -> list[Pending]:
    staff = await own_active_staff(auth)
    resource, zone, _ = await duties.place(auth, trip, duties.TAKE)
    if (
        staff not in (trip.taker_id, trip.backup_id)
        or trip.status != "running"
        or trip.date != datetime.now(zone).date()
        or not await duties.eligible(auth, trip, resource, staff)
    ):
        raise not_found()
    riders = {r.learner_id: r for r in await duties.riders(auth, trip)}
    rows = []
    for mark in await auth.ctx.db.scalars(
        select(LeaderMark).where(LeaderMark.trip_id == trip.id).order_by(LeaderMark.at)
    ):
        rider = riders.get(mark.rider_id)
        if rider and not any(m.event in (mark.event, "absent") for m in rider.marks):
            rows.append(Pending(id=mark.id, name=rider.name, event=mark.event))
    return rows


async def confirm(writer: Writer, mark_id: str, data: Confirm) -> ResponseId:
    db = writer.auth.ctx.db
    mark = await db.get(LeaderMark, mark_id)
    if not mark:
        raise not_found()
    trip = await writer.get(TransportTrip, mark.trip_id, lock=True)
    if mark.id not in {p.id for p in await review(writer.auth, trip)}:
        raise conflict()
    if await db.scalar(select(Learner.person_id).where(Learner.id == mark.leader_id)) == writer.auth.ctx.person_id:
        raise not_found()
    body = BoardingScanIn.model_validate_json(
        json.dumps(
            {
                "tripId": trip.id,
                "learnerId": mark.rider_id,
                "stopId": mark.stop_id,
                "event": mark.event,
                "method": "manual",
                "at": mark.at.isoformat().replace("+00:00", "Z"),
                "clientId": mark.id,
                "deviceId": data.device_id,
            }
        )
    )
    await duties.check_scan(writer, body)
    row, _ = await trips.scan(writer, body)
    return ResponseId(id=row.id)
