"""M66 student bus leader qualification, provisional list, append-only marks and staff confirmation (D311)."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import cast
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import Request
from sqlalchemy import func, or_, select

from nexus.core.permissions import Authorized, Resource, guard_of, require
from nexus.modules.m01.models import Campus, Institution
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m56.writes import Writer
from nexus.modules.m66 import journey, messages, service
from nexus.modules.m66.group_models import TripBus, TripGroup, TripPlacement, TripStudentLeaderMark
from nexus.modules.m66.journey_group_schemas import (
    LEAD,
    LeaderEvent,
    StudentBusCheckpointOut,
    StudentBusListOut,
    StudentBusRiderOut,
    StudentLeaderConfirmIn,
    StudentLeaderMarkIn,
    StudentMarkReceiptOut,
    latest_placements,
)
from nexus.modules.m66.journey_models import STAY_KINDS, TripJourneyCheckpoint, TripJourneyMark
from nexus.modules.m66.models import Trip, TripLearner


def student_leader_guard():  # type: ignore[no-untyped-def]
    guard = require(None, "M66")
    transaction = asynccontextmanager(guard)

    async def dep(request: Request) -> AsyncIterator[Authorized]:
        async with transaction(request) as auth:
            if not auth.grants.has(LEAD):
                raise forbidden()
            yield auth

    dep.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return dep


async def _current_placements(auth: Authorized, trip: Trip) -> dict[tuple[str, str], TripPlacement]:
    rows = list(
        await auth.ctx.db.scalars(
            select(TripPlacement)
            .where(TripPlacement.trip_id == trip.id, TripPlacement.trip_version == trip.current_version)
            .order_by(TripPlacement.effective_at, TripPlacement.id)
        )
    )
    return latest_placements(rows)


async def qualified_student(
    auth: Authorized, trip: Trip, bus_id: str, learner_id: str, min_age: int, *, own: bool
) -> bool:
    db = auth.ctx.db
    plan = await service.current_version(auth, trip)
    zone_name = await db.scalar(
        select(Institution.time_zone)
        .join(Campus, Campus.institution_id == Institution.id)
        .where(Campus.id == trip.campus_id)
    )
    if zone_name is None:
        raise not_found()
    day = plan.departs_at.astimezone(ZoneInfo(zone_name)).date()
    stmt = (
        select(Person.date_of_birth)
        .select_from(Learner)
        .join(Person, Person.id == Learner.person_id)
        .join(RoleProfile, RoleProfile.id == Learner.role_profile_id)
        .where(
            Learner.id == learner_id,
            Learner.id.in_(select(TripLearner.learner_id).where(TripLearner.trip_id == trip.id)),
            Learner.status == "enrolled",
            Learner.retention_state == "active",
            Person.retention_state == "active",
            RoleProfile.kind == "learner",
            RoleProfile.status == "active",
            RoleProfile.effective_from <= day,
            or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= day),
        )
    )
    if own:
        stmt = stmt.where(Person.id == auth.ctx.person_id)
    born = await db.scalar(stmt)
    if born is None or day.year - born.year - ((day.month, day.day) < (born.month, born.day)) < min_age:
        return False
    current = (await _current_placements(auth, trip)).get(("learner", learner_id))
    return current is not None and current.bus_id == bus_id


async def bus_staff_ids(auth: Authorized, trip: Trip, bus_id: str) -> set[str]:
    group_staff = set(
        await auth.ctx.db.scalars(
            select(TripGroup.staff_profile_id).where(
                TripGroup.trip_id == trip.id,
                TripGroup.trip_version == trip.current_version,
                TripGroup.bus_id == bus_id,
            )
        )
    )
    placed = await _current_placements(auth, trip)
    return group_staff | {p.person_ref_id for p in placed.values() if p.person_kind == "staff" and p.bus_id == bus_id}


async def _leader_bus(auth: Authorized, trip_id: str, bus_id: str) -> tuple[Trip, TripBus]:
    if "\x00" in trip_id or "\x00" in bus_id:
        raise not_found()
    db = auth.ctx.db
    trip = await db.scalar(select(Trip).where(Trip.id == trip_id))
    if trip is None or trip.status not in ("confirmed", "running"):
        raise not_found()
    base = await journey.place(auth, trip)
    leader_place = Resource(
        group_id=base.group_id,
        institution_id=base.institution_id,
        campus_id=base.campus_id,
        owner_user_id=auth.ctx.user_id,
    )
    if not auth.grants.allows(LEAD, leader_place):
        raise not_found()
    bus = await db.scalar(
        select(TripBus).where(
            TripBus.id == bus_id, TripBus.trip_id == trip.id, TripBus.trip_version == trip.current_version
        )
    )
    if (
        bus is None
        or not bus.student_leader_active
        or bus.student_leader_learner_id is None
        or bus.student_leader_min_age is None
        or not await qualified_student(
            auth, trip, bus.id, bus.student_leader_learner_id, bus.student_leader_min_age, own=True
        )
    ):
        raise not_found()
    return trip, bus


async def student_list(auth: Authorized, trip_id: str, bus_id: str) -> StudentBusListOut:
    trip, bus = await _leader_bus(auth, trip_id, bus_id)
    db = auth.ctx.db
    tv = (trip.id, trip.current_version)
    placed = await _current_placements(auth, trip)
    bus_learners = [p.person_ref_id for p in placed.values() if p.person_kind == "learner" and p.bus_id == bus.id]
    learner_names = {
        lid: journey.person_name(person)
        for lid, person in await db.execute(
            select(Learner.id, Person)
            .join(Person, Person.id == Learner.person_id)
            .where(Learner.id.in_(bus_learners or [""]))
        )
    }
    cps = list(
        await db.scalars(
            select(TripJourneyCheckpoint)
            .where(
                TripJourneyCheckpoint.trip_id == tv[0],
                TripJourneyCheckpoint.trip_version == tv[1],
                TripJourneyCheckpoint.kind.not_in(STAY_KINDS),
            )
            .order_by(TripJourneyCheckpoint.position)
        )
    )
    proposed = list(
        await db.scalars(
            select(TripStudentLeaderMark)
            .where(TripStudentLeaderMark.bus_id == bus.id, TripStudentLeaderMark.trip_version == tv[1])
            .order_by(TripStudentLeaderMark.recorded_at, TripStudentLeaderMark.id)
        )
    )
    riders = [
        StudentBusRiderOut(
            learner_id=lid,
            name=learner_names.get(lid, lid),
            events=sorted({cast(LeaderEvent, m.event) for m in proposed if m.rider_learner_id == lid}),
        )
        for lid in sorted(bus_learners, key=lambda x: (learner_names.get(x, x), x))
    ]
    return StudentBusListOut(
        trip_id=trip.id,
        trip_version=trip.current_version,
        bus_id=bus.id,
        bus_label=bus.label,
        checkpoints=[StudentBusCheckpointOut(id=c.id, name=c.name, kind=c.kind) for c in cps],
        riders=riders,
    )


async def propose_student_mark(auth: Authorized, body: StudentLeaderMarkIn) -> tuple[StudentMarkReceiptOut, bool]:
    db = auth.ctx.db
    lock_key = f"m66:slmark:{auth.ctx.tenant.tenant_id}:{body.client_id}"
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(lock_key, 0))))
    trip, bus = await _leader_bus(auth, body.trip_id, body.bus_id)
    assert bus.student_leader_learner_id is not None
    existing = await db.scalar(select(TripStudentLeaderMark).where(TripStudentLeaderMark.client_id == body.client_id))
    if existing is not None:
        if (
            existing.trip_id,
            existing.trip_version,
            existing.bus_id,
            existing.checkpoint_id,
            existing.leader_learner_id,
            existing.rider_learner_id,
            existing.event,
            existing.recorded_at,
        ) != (
            trip.id,
            body.trip_version,
            bus.id,
            body.checkpoint_id,
            bus.student_leader_learner_id,
            body.rider_learner_id,
            body.event,
            body.recorded_at,
        ):
            raise conflict()
        return StudentMarkReceiptOut(id=existing.id), False
    if body.trip_version != trip.current_version or body.recorded_at > datetime.now(UTC):
        raise conflict()
    cp = await db.scalar(
        select(TripJourneyCheckpoint).where(
            TripJourneyCheckpoint.id == body.checkpoint_id,
            TripJourneyCheckpoint.trip_id == trip.id,
            # Night and morning checks belong to staff on duty; a bus list never reaches them.
            TripJourneyCheckpoint.kind.not_in(STAY_KINDS),
        )
    )
    if cp is None:
        raise not_found()
    if cp.trip_version != trip.current_version:
        raise conflict()
    # A confirmed mark counts as present, so "got off" is refused where the count is of people on the bus.
    if body.event == "got_off" and cp.kind in ("departure", "bus"):
        raise conflict()
    rider_place = (await _current_placements(auth, trip)).get(("learner", body.rider_learner_id))
    if rider_place is None or rider_place.bus_id != bus.id:
        raise not_found()
    row = TripStudentLeaderMark(
        id=f"trip-sl-mark-{uuid4()}",
        tenant_id=trip.tenant_id,
        leader_learner_id=bus.student_leader_learner_id,
        **body.model_dump(),
    )
    db.add(row)
    await db.flush()
    await Writer(auth, LEAD, None).audit("tripStudentLeaderMark", row.id, "busId", "checkpointId", "event")
    return StudentMarkReceiptOut(id=row.id), True


async def confirm_student_mark(writer: Writer, mark_id: str, body: StudentLeaderConfirmIn) -> StudentMarkReceiptOut:
    if writer.staff_id is None:
        raise forbidden()
    if "\x00" in mark_id:
        raise not_found()
    auth = writer.auth
    db = auth.ctx.db
    mark = await db.scalar(select(TripStudentLeaderMark).where(TripStudentLeaderMark.id == mark_id))
    if mark is None:
        raise not_found()
    trip, _, _ = await journey.scoped_trip(auth, mark.trip_id, lock=True, require_record=True)
    if mark.trip_version != trip.current_version or trip.status not in ("confirmed", "running"):
        raise conflict()
    if writer.staff_id not in await bus_staff_ids(auth, trip, mark.bus_id):
        raise forbidden()
    if await db.scalar(select(Learner.person_id).where(Learner.id == mark.leader_learner_id)) == auth.ctx.person_id:
        raise forbidden()
    if (
        await db.scalar(select(TripJourneyMark.id).where(TripJourneyMark.student_leader_mark_id == mark.id).limit(1))
        is not None
    ):
        raise conflict()
    rider_place = (await _current_placements(auth, trip)).get(("learner", mark.rider_learner_id))
    if rider_place is None or rider_place.bus_id != mark.bus_id:
        raise conflict()
    official = TripJourneyMark(
        id=f"trip-journey-mark-{uuid4()}",
        tenant_id=trip.tenant_id,
        trip_id=trip.id,
        trip_version=trip.current_version,
        checkpoint_id=mark.checkpoint_id,
        person_kind="learner",
        person_ref_id=mark.rider_learner_id,
        status="present",
        recorded_at=mark.recorded_at,
        recorded_by_staff_profile_id=writer.staff_id,
        client_id=uuid4(),
        device_id=body.device_id,
        bus_id=mark.bus_id,
        group_id=rider_place.group_id,
        student_leader_mark_id=mark.id,
    )
    db.add(official)
    await db.flush()
    cp = await db.scalar(select(TripJourneyCheckpoint).where(TripJourneyCheckpoint.id == mark.checkpoint_id))
    if cp is not None:
        await messages.notify(writer, trip, cp)
    await writer.audit("tripJourneyMark", official.id, "tripId", "checkpointId", "busId", "studentLeaderMarkId")
    return StudentMarkReceiptOut(id=official.id)
