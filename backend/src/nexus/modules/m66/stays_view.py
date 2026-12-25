"""M66 overnight stays read view, local nights calculation and night-check access guard (NEX-833)."""

from datetime import date, timedelta
from typing import cast
from zoneinfo import ZoneInfo

from sqlalchemy import select

from nexus.core.permissions import Authorized, Resource
from nexus.modules.m01.models import Campus, Institution
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m66 import groups_view, journey, service
from nexus.modules.m66.journey_models import TripJourneyCheckpoint, TripJourneyClearance, TripJourneyMark
from nexus.modules.m66.journey_schemas import JourneyParticipantOut
from nexus.modules.m66.models import Trip
from nexus.modules.m66.stay_models import TripNightDuty, TripRoomPlacement, TripStayRoom
from nexus.modules.m66.stay_schemas import (
    CHANGE_REASONS,
    RoomOccupantKind,
    StayCheckKind,
    TripStayCheckSummaryOut,
    TripStayDutyStaffOut,
    TripStayNightOut,
    TripStayNightRoomOut,
    TripStayOccupantOut,
    TripStayRoomCountOut,
    TripStayRoomOut,
    TripStaysViewOut,
    TripStayUnassignedLearnerOut,
)


async def trip_nights(auth: Authorized, trip: Trip) -> tuple[list[date], ZoneInfo, str]:
    plan = await service.current_version(auth, trip)
    if not plan.overnight:
        raise conflict()
    zone_name = await auth.ctx.db.scalar(
        select(Institution.time_zone)
        .join(Campus, Campus.institution_id == Institution.id)
        .where(Campus.id == trip.campus_id)
    )
    if zone_name is None:
        raise not_found()
    tz = ZoneInfo(zone_name)
    start = plan.departs_at.astimezone(tz).date()
    end = plan.returns_at.astimezone(tz).date()
    nights = [start + timedelta(days=i) for i in range((end - start).days)]
    if not nights:
        raise conflict()
    return nights, tz, zone_name


def placements_for_night(rows: list[TripRoomPlacement], night: date) -> dict[tuple[str, str], TripRoomPlacement]:
    eligible = sorted(
        (r for r in rows if r.from_night <= night),
        key=lambda r: (r.from_night, r.recorded_at, r.id),
    )
    return {(r.person_kind, r.person_ref_id): r for r in eligible}


async def require_night_check_actor(
    auth: Authorized, trip: Trip, resource: Resource, cp: TripJourneyCheckpoint, actor_staff_id: str
) -> None:
    if cp.kind not in ("night_check", "morning_check"):
        return
    if auth.grants.allows(service.MANAGE, resource) or actor_staff_id == trip.leader_staff_profile_id:
        return
    if cp.stay_night is None:
        raise forbidden()
    on_duty = await auth.ctx.db.scalar(
        select(TripNightDuty.id)
        .where(
            TripNightDuty.trip_id == trip.id,
            TripNightDuty.trip_version == trip.current_version,
            TripNightDuty.night == cp.stay_night,
            TripNightDuty.staff_profile_id == actor_staff_id,
        )
        .limit(1)
    )
    if on_duty is None:
        raise forbidden()


def _check_summary(
    cp: TripJourneyCheckpoint | None,
    rooms: list[TripStayRoom],
    roster: list[JourneyParticipantOut],
    night_map: dict[tuple[str, str], TripRoomPlacement],
    marks_map: dict[tuple[str, str, str], TripJourneyMark],
    cl_map: dict[str, TripJourneyClearance],
) -> TripStayCheckSummaryOut | None:
    if cp is None:
        return None
    confirmed_all = sum(
        1 for p in roster if (m := marks_map.get((cp.id, p.kind, p.ref_id))) is not None and m.status == "present"
    )
    room_counts: list[TripStayRoomCountOut] = []
    placed_keys: set[tuple[str, str]] = set()
    for r in rooms:
        members = [p for p in roster if (pl := night_map.get((p.kind, p.ref_id))) is not None and pl.room_id == r.id]
        for p in members:
            placed_keys.add((p.kind, p.ref_id))
        conf = sum(
            1 for p in members if (m := marks_map.get((cp.id, p.kind, p.ref_id))) is not None and m.status == "present"
        )
        room_counts.append(
            TripStayRoomCountOut(
                room_id=r.id,
                stay_place=r.stay_place,
                label=r.label,
                occupant_kind=cast(RoomOccupantKind, r.occupant_kind),
                expected_count=len(members),
                confirmed_count=conf,
                missing_count=len(members) - conf,
            )
        )
    unassigned = [p for p in roster if (p.kind, p.ref_id) not in placed_keys]
    un_conf = sum(
        1 for p in unassigned if (m := marks_map.get((cp.id, p.kind, p.ref_id))) is not None and m.status == "present"
    )
    return TripStayCheckSummaryOut(
        checkpoint_id=cp.id,
        kind=cast(StayCheckKind, cp.kind),
        expected_count=len(roster),
        confirmed_count=confirmed_all,
        missing_count=len(roster) - confirmed_all,
        cleared=journey.is_cleared(roster, cp.id, marks_map, cl_map.get(cp.id)),
        room_counts=room_counts,
        unassigned_expected=len(unassigned),
        unassigned_confirmed=un_conf,
    )


async def build_stays_view(
    auth: Authorized, trip: Trip, resource: Resource, active_staff: str | None
) -> TripStaysViewOut:
    nights, _, tz_name = await trip_nights(auth, trip)
    db = auth.ctx.db
    tv = (trip.id, trip.current_version)
    rooms = list(
        await db.scalars(
            select(TripStayRoom)
            .where(TripStayRoom.trip_id == tv[0], TripStayRoom.trip_version == tv[1])
            .order_by(TripStayRoom.position)
        )
    )
    placements = list(
        await db.scalars(
            select(TripRoomPlacement)
            .where(TripRoomPlacement.trip_id == tv[0], TripRoomPlacement.trip_version == tv[1])
            .order_by(TripRoomPlacement.from_night, TripRoomPlacement.recorded_at, TripRoomPlacement.id)
        )
    )
    duties = list(
        await db.scalars(
            select(TripNightDuty)
            .where(TripNightDuty.trip_id == tv[0], TripNightDuty.trip_version == tv[1])
            .order_by(TripNightDuty.night, TripNightDuty.position)
        )
    )
    cps = list(
        await db.scalars(
            select(TripJourneyCheckpoint).where(
                TripJourneyCheckpoint.trip_id == tv[0],
                TripJourneyCheckpoint.trip_version == tv[1],
                TripJourneyCheckpoint.kind.in_(("night_check", "morning_check")),
            )
        )
    )
    cp_ids = [c.id for c in cps]
    marks = (
        list(
            await db.scalars(
                select(TripJourneyMark)
                .where(TripJourneyMark.checkpoint_id.in_(cp_ids))
                .order_by(TripJourneyMark.recorded_at, TripJourneyMark.id)
            )
        )
        if cp_ids
        else []
    )
    clearances = (
        list(
            await db.scalars(
                select(TripJourneyClearance)
                .where(TripJourneyClearance.checkpoint_id.in_(cp_ids))
                .order_by(TripJourneyClearance.cleared_at, TripJourneyClearance.id)
            )
        )
        if cp_ids
        else []
    )
    marks_map, cl_map = journey.latest_marks(marks), journey.latest_clearances(clearances)
    cp_by_key = {(c.stay_night, c.kind): c for c in cps}
    roster = await journey.participants(auth, trip)
    s_names = await journey.staff_names(auth, {d.staff_profile_id for d in duties})
    can_manage, _ = await groups_view.can_manage_groups(auth, trip)
    is_manager = auth.grants.allows(service.MANAGE, resource) and active_staff is not None
    is_leader = active_staff is not None and active_staff == trip.leader_staff_profile_id

    out_nights: list[TripStayNightOut] = []
    nights_without_duty: list[date] = []
    unchecked = 0
    for night in nights:
        night_duties = [d for d in duties if d.night == night]
        duty_ids = {d.staff_profile_id for d in night_duties}
        if not night_duties:
            nights_without_duty.append(night)
        night_map = placements_for_night(placements, night)
        night_rooms: list[TripStayNightRoomOut] = []
        assigned_learners: set[str] = set()
        for r in rooms:
            occ = [
                TripStayOccupantOut(person_kind=p.kind, person_ref_id=p.ref_id, name=p.name)
                for p in roster
                if (pl := night_map.get((p.kind, p.ref_id))) is not None and pl.room_id == r.id
            ]
            for o in occ:
                if o.person_kind == "learner":
                    assigned_learners.add(o.person_ref_id)
            night_rooms.append(
                TripStayNightRoomOut(
                    room_id=r.id,
                    stay_place=r.stay_place,
                    label=r.label,
                    beds=r.beds,
                    occupant_kind=cast(RoomOccupantKind, r.occupant_kind),
                    occupants=occ,
                )
            )
        unassigned_learners = [
            TripStayUnassignedLearnerOut(learner_id=p.ref_id, name=p.name)
            for p in roster
            if p.kind == "learner" and p.ref_id not in assigned_learners
        ]
        nc = _check_summary(cp_by_key.get((night, "night_check")), rooms, roster, night_map, marks_map, cl_map)
        mc = _check_summary(cp_by_key.get((night, "morning_check")), rooms, roster, night_map, marks_map, cl_map)
        if nc is None or not nc.cleared:
            unchecked += 1
        if mc is None or not mc.cleared:
            unchecked += 1
        can_check = (
            is_manager
            or is_leader
            or (active_staff is not None and active_staff in duty_ids and auth.grants.allows(service.RECORD, resource))
        )
        out_nights.append(
            TripStayNightOut(
                night=night,
                duty_staff=[
                    TripStayDutyStaffOut(
                        staff_profile_id=d.staff_profile_id, name=s_names.get(d.staff_profile_id, d.staff_profile_id)
                    )
                    for d in night_duties
                ],
                has_duty=bool(night_duties),
                can_check=can_check,
                rooms=night_rooms,
                unassigned_learners=unassigned_learners,
                night_check=nc,
                morning_check=mc,
            )
        )
    return TripStaysViewOut(
        trip_id=trip.id,
        trip_version=trip.current_version,
        overnight=True,
        time_zone=tz_name,
        can_manage=can_manage,
        rooms=[
            TripStayRoomOut(
                id=r.id,
                position=r.position,
                stay_place=r.stay_place,
                label=r.label,
                beds=r.beds,
                occupant_kind=cast(RoomOccupantKind, r.occupant_kind),
            )
            for r in rooms
        ],
        nights=out_nights,
        nights_without_duty=nights_without_duty,
        unchecked_count=unchecked,
        change_reasons=list(CHANGE_REASONS),
    )


async def get_stays_view(auth: Authorized, trip_id: str) -> TripStaysViewOut:
    trip, resource, active_staff = await journey.scoped_trip(auth, trip_id)
    return await build_stays_view(auth, trip, resource, active_staff)
