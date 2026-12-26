"""M66 journey attendance checkpoints: scope, versioned roster and read views."""

from typing import cast

from sqlalchemy import select

from nexus.core.permissions import Authorized, Resource
from nexus.modules.m01.models import Campus, Institution
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import not_found
from nexus.modules.m64.service import staff_id
from nexus.modules.m66 import service
from nexus.modules.m66.journey_models import (
    STAY_KINDS,
    TripJourneyCheckpoint,
    TripJourneyClearance,
    TripJourneyHelper,
    TripJourneyMark,
)
from nexus.modules.m66.journey_schemas import (
    CheckpointKind,
    JourneyCheckpointOut,
    JourneyClearanceSummaryOut,
    JourneyMarkStatus,
    JourneyParticipantOut,
    JourneyPersonRefOut,
    JourneyPersonStateOut,
    JourneyPersonStateStatus,
    JourneyViewOut,
    PersonKind,
)
from nexus.modules.m66.models import Trip, TripLearner, TripStaff
from nexus.modules.m66.schemas import Status

REASON_FIELD = "trip_journey_clearances.reason"


def person_name(person: Person) -> str:
    return person.preferred_name or person.legal_name


async def place(auth: Authorized, trip: Trip) -> Resource:
    stmt = select(Campus, Institution).join(Institution, Institution.id == Campus.institution_id)
    row = (await auth.ctx.db.execute(stmt.where(Campus.id == trip.campus_id))).one_or_none()
    if row is None:
        raise not_found()
    campus, school = row
    return Resource(group_id=school.group_id, institution_id=school.id, campus_id=campus.id)


async def is_trip_staff(auth: Authorized, trip: Trip, active_staff: str | None) -> bool:
    if active_staff is None:
        return False
    if trip.leader_staff_profile_id == active_staff:
        return True
    stmt = select(TripStaff.staff_profile_id).where(
        TripStaff.trip_id == trip.id, TripStaff.staff_profile_id == active_staff
    )
    return await auth.ctx.db.scalar(stmt.limit(1)) is not None


async def scoped_trip(
    auth: Authorized,
    trip_id: str,
    *,
    lock: bool = False,
    require_manage: bool = False,
    require_record: bool = False,
) -> tuple[Trip, Resource, str | None]:
    if "\x00" in trip_id:
        raise not_found()
    stmt = select(Trip).where(Trip.id == trip_id)
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    trip = await auth.ctx.db.scalar(stmt)
    if trip is None:
        raise not_found()
    resource = await place(auth, trip)
    active_staff = await staff_id(auth)
    can_manage = auth.grants.allows(service.MANAGE, resource)
    if require_manage:
        if not can_manage:
            raise not_found()
        return trip, resource, active_staff
    right = service.RECORD if require_record else service.READ
    if not (can_manage or (await is_trip_staff(auth, trip, active_staff) and auth.grants.allows(right, resource))):
        raise not_found()
    return trip, resource, active_staff


async def participants(auth: Authorized, trip: Trip) -> list[JourneyParticipantOut]:
    db = auth.ctx.db
    learner_rows = await db.execute(
        select(TripLearner.learner_id, Person)
        .join(Learner, Learner.id == TripLearner.learner_id)
        .join(Person, Person.id == Learner.person_id)
        .where(TripLearner.trip_id == trip.id)
        .order_by(TripLearner.position)
    )
    people = [
        JourneyParticipantOut(kind="learner", ref_id=lid, name=person_name(person), role_label=None)
        for lid, person in learner_rows
    ]
    staff_ids = [
        trip.leader_staff_profile_id,
        *await db.scalars(
            select(TripStaff.staff_profile_id).where(TripStaff.trip_id == trip.id).order_by(TripStaff.position)
        ),
    ]
    s_names = await staff_names(auth, set(staff_ids))
    people.extend(
        JourneyParticipantOut(kind="staff", ref_id=rp_id, name=s_names.get(rp_id, rp_id), role_label=None)
        for rp_id in staff_ids
    )
    helpers = await db.scalars(
        select(TripJourneyHelper)
        .where(TripJourneyHelper.trip_id == trip.id, TripJourneyHelper.trip_version == trip.current_version)
        .order_by(TripJourneyHelper.position)
    )
    people.extend(
        JourneyParticipantOut(kind="helper", ref_id=h.id, name=h.name, role_label=h.role_label) for h in helpers
    )
    return people


async def staff_names(auth: Authorized, staff_ids: set[str]) -> dict[str, str]:
    if not staff_ids:
        return {}
    rows = await auth.ctx.db.execute(
        select(RoleProfile.id, Person)
        .join(Person, Person.id == RoleProfile.person_id)
        .where(RoleProfile.id.in_(staff_ids))
    )
    return {rp_id: person_name(person) for rp_id, person in rows}


def latest_marks(marks: list[TripJourneyMark]) -> dict[tuple[str, str, str], TripJourneyMark]:
    return {(row.checkpoint_id, row.person_kind, row.person_ref_id): row for row in marks}


def latest_clearances(clearances: list[TripJourneyClearance]) -> dict[str, TripJourneyClearance]:
    return {row.checkpoint_id: row for row in clearances}


def is_cleared(
    roster: list[JourneyParticipantOut],
    checkpoint_id: str,
    marks_map: dict[tuple[str, str, str], TripJourneyMark],
    clearance: TripJourneyClearance | None,
) -> bool:
    if clearance is None:
        return False
    unconfirmed = {
        (p.kind, p.ref_id)
        for p in roster
        if (mark := marks_map.get((checkpoint_id, p.kind, p.ref_id))) is None or mark.status != "present"
    }
    excepted = {(str(item["kind"]), str(item["refId"])) for item in clearance.excepted_people}
    return unconfirmed <= excepted


def _refs(raw: list[dict[str, str]]) -> list[JourneyPersonRefOut]:
    return [JourneyPersonRefOut(kind=cast(PersonKind, item["kind"]), ref_id=str(item["refId"])) for item in raw]


def _person_state(
    p: JourneyParticipantOut,
    mark: TripJourneyMark | None,
    names: dict[str, str],
    assign: tuple[str, str, str | None, str | None] | None = None,
) -> JourneyPersonStateOut:
    status: JourneyPersonStateStatus = cast(JourneyMarkStatus, mark.status) if mark else "unmarked"
    return JourneyPersonStateOut(
        kind=p.kind,
        ref_id=p.ref_id,
        name=p.name,
        role_label=p.role_label,
        status=status,
        recorded_at=mark.recorded_at if mark else None,
        recorded_by_staff_profile_id=mark.recorded_by_staff_profile_id if mark else None,
        recorded_by_name=names.get(mark.recorded_by_staff_profile_id) if mark else None,
        bus_id=assign[0] if assign else None,
        bus_label=assign[1] if assign else None,
        group_id=assign[2] if assign else None,
        group_label=assign[3] if assign else None,
    )


def _clearance_summary(cl: TripJourneyClearance | None, names: dict[str, str]) -> JourneyClearanceSummaryOut | None:
    if cl is None:
        return None
    return JourneyClearanceSummaryOut(
        id=cl.id,
        cleared_at=cl.cleared_at,
        cleared_by_staff_profile_id=cl.cleared_by_staff_profile_id,
        cleared_by_name=names.get(cl.cleared_by_staff_profile_id, cl.cleared_by_staff_profile_id),
        excepted_people=_refs(cl.excepted_people),
        has_reason=cl.reason is not None,
    )


async def build_view(auth: Authorized, trip: Trip, resource: Resource, active_staff: str | None) -> JourneyViewOut:
    db = auth.ctx.db
    roster = await participants(auth, trip)
    tv = (trip.id, trip.current_version)
    checkpoints = list(
        await db.scalars(
            select(TripJourneyCheckpoint)
            .where(TripJourneyCheckpoint.trip_id == tv[0], TripJourneyCheckpoint.trip_version == tv[1])
            .order_by(TripJourneyCheckpoint.position)
        )
    )
    marks = list(
        await db.scalars(
            select(TripJourneyMark)
            .where(TripJourneyMark.trip_id == tv[0], TripJourneyMark.trip_version == tv[1])
            .order_by(TripJourneyMark.recorded_at, TripJourneyMark.id)
        )
    )
    clearances = list(
        await db.scalars(
            select(TripJourneyClearance)
            .where(TripJourneyClearance.trip_id == tv[0], TripJourneyClearance.trip_version == tv[1])
            .order_by(TripJourneyClearance.cleared_at, TripJourneyClearance.id)
        )
    )
    marks_map, clearances_map = latest_marks(marks), latest_clearances(clearances)
    actor_ids = {m.recorded_by_staff_profile_id for m in marks_map.values()} | {
        c.cleared_by_staff_profile_id for c in clearances_map.values()
    }
    names = await staff_names(auth, actor_ids)
    from nexus.modules.m66 import journey_groups, movements

    assignments = await journey_groups.load_assignments(auth, trip)
    trip_movements = await movements.load_movements(auth, trip)
    out_checkpoints = []
    for cp in checkpoints:
        cl = clearances_map.get(cp.id)
        cp_roster = movements.expected_at_checkpoint(roster, checkpoints, trip_movements, cp, marks_map, cl)
        cp_cleared = is_cleared(cp_roster, cp.id, marks_map, cl)
        cutoff = cl.cleared_at if cp_cleared and cl is not None else None
        assign_map, bus_counts, group_counts, unplaced_count = journey_groups.checkpoint_breakdowns(
            assignments if cp.kind not in STAY_KINDS else journey_groups.NO_ASSIGNMENTS,
            cp_roster,
            marks_map,
            cp.id,
            cutoff,
        )
        states = [
            _person_state(p, marks_map.get((cp.id, p.kind, p.ref_id)), names, assign_map.get((p.kind, p.ref_id)))
            for p in cp_roster
        ]
        confirmed = sum(1 for s in states if s.status == "present")
        out_checkpoints.append(
            JourneyCheckpointOut(
                id=cp.id,
                position=cp.position,
                kind=cast(CheckpointKind, cp.kind),
                name=cp.name,
                place=cp.place,
                planned_at=cp.planned_at,
                stay_night=cp.stay_night,
                expected_count=len(cp_roster),
                confirmed_count=confirmed,
                missing_count=len(cp_roster) - confirmed,
                people=states,
                cleared=cp_cleared,
                clearance=_clearance_summary(cl, names),
                bus_counts=bus_counts,
                group_counts=group_counts,
                unplaced_count=unplaced_count,
            )
        )
    can_manage = auth.grants.allows(service.MANAGE, resource) and active_staff is not None
    staff_member = await is_trip_staff(auth, trip, active_staff)
    return JourneyViewOut(
        trip_id=trip.id,
        trip_title=trip.title,
        trip_status=cast(Status, trip.status),
        trip_version=trip.current_version,
        leader_staff_profile_id=trip.leader_staff_profile_id,
        can_plan=can_manage,
        can_record=can_manage or (staff_member and auth.grants.allows(service.RECORD, resource)),
        is_leader=active_staff is not None and active_staff == trip.leader_staff_profile_id,
        plan_locked=trip.status in ("running", "completed", "cancelled") or bool(marks) or bool(clearances),
        participants=roster,
        checkpoints=out_checkpoints,
    )


async def get_view(auth: Authorized, trip_id: str) -> JourneyViewOut:
    trip, resource, active_staff = await scoped_trip(auth, trip_id)
    return await build_view(auth, trip, resource, active_staff)
