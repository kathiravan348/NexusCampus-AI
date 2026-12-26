"""M66 trip buses/groups read views and between-counts move-lock check (NEX-832)."""

from typing import cast

from sqlalchemy import select

from nexus.core.permissions import Authorized
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import not_found
from nexus.modules.m52.service import own_learners
from nexus.modules.m64.service import staff_id
from nexus.modules.m66 import journey, service
from nexus.modules.m66.group_models import TripBus, TripGroup, TripPlacement, TripStudentLeaderMark
from nexus.modules.m66.journey_group_schemas import (
    LEAD,
    LeaderEvent,
    OwnPlacementOut,
    PendingLeaderMarkOut,
    TripBusOut,
    TripGroupOut,
    TripGroupsViewOut,
    TripPlacementOut,
    latest_placements,
)
from nexus.modules.m66.journey_models import STAY_KINDS, TripJourneyCheckpoint, TripJourneyClearance, TripJourneyMark
from nexus.modules.m66.journey_schemas import JourneyParticipantOut, PersonKind
from nexus.modules.m66.models import Trip


async def can_manage_groups(auth: Authorized, trip: Trip) -> tuple[bool, str | None]:
    resource = await journey.place(auth, trip)
    active = await staff_id(auth)
    if active is None:
        return False, None
    if auth.grants.allows(service.MANAGE, resource):
        return True, active
    if active == trip.leader_staff_profile_id and auth.grants.allows(service.RECORD, resource):
        return True, active
    return False, active


async def buses_in_transit(auth: Authorized, trip: Trip, bus_ids: set[str]) -> bool:
    """True while one of these buses is between its own departure count/clearance and its next count."""
    db = auth.ctx.db
    tv = (trip.id, trip.current_version)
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
    if not cps:
        return False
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
    placements = list(
        await db.scalars(
            select(TripPlacement)
            .where(TripPlacement.trip_id == tv[0], TripPlacement.trip_version == tv[1])
            .order_by(TripPlacement.effective_at, TripPlacement.id)
        )
    )
    current = latest_placements(placements)
    roster = await journey.participants(auth, trip)
    on_board = {pl.bus_id for p in roster if (pl := current.get((p.kind, p.ref_id))) is not None}
    marks_map, cl_map = journey.latest_marks(marks), journey.latest_clearances(clearances)

    def counted(bus_id: str) -> set[str]:
        # An empty bus has no count of its own, so it follows the trip.
        if bus_id not in on_board:
            return {m.checkpoint_id for m in marks}
        return {
            m.checkpoint_id
            for m in marks
            if (m.bus_id or ((pl := current.get((m.person_kind, m.person_ref_id))) and pl.bus_id)) == bus_id
        }

    from nexus.modules.m66 import movements

    trip_movements = await movements.load_movements(auth, trip)
    for bus_id in bus_ids:
        started = counted(bus_id)
        latest = next((cp for cp in reversed(cps) if cp.id in started or cp.id in cl_map), None)
        if latest is not None:
            cp_roster = movements.expected_at_checkpoint(
                roster, cps, trip_movements, latest, marks_map, cl_map.get(latest.id)
            )
            if journey.is_cleared(cp_roster, latest.id, marks_map, cl_map.get(latest.id)) or (
                latest.kind == "departure" and latest.id in started
            ):
                return True
    return False


async def build_groups_view(auth: Authorized, trip: Trip) -> TripGroupsViewOut:
    db = auth.ctx.db
    tv = (trip.id, trip.current_version)
    buses = list(
        await db.scalars(
            select(TripBus).where(TripBus.trip_id == tv[0], TripBus.trip_version == tv[1]).order_by(TripBus.position)
        )
    )
    groups = list(
        await db.scalars(
            select(TripGroup)
            .where(TripGroup.trip_id == tv[0], TripGroup.trip_version == tv[1])
            .order_by(TripGroup.position)
        )
    )
    placements = list(
        await db.scalars(
            select(TripPlacement)
            .where(TripPlacement.trip_id == tv[0], TripPlacement.trip_version == tv[1])
            .order_by(TripPlacement.effective_at, TripPlacement.id)
        )
    )
    current = latest_placements(placements)
    bus_by_id, group_by_id = {b.id: b for b in buses}, {g.id: g for g in groups}
    roster = await journey.participants(auth, trip)
    roster_map: dict[tuple[str, str], JourneyParticipantOut] = {(p.kind, p.ref_id): p for p in roster}
    can_manage, _ = await can_manage_groups(auth, trip)
    used_by_bus = {b.id: 0 for b in buses}
    for key, pl in current.items():
        if key in roster_map and pl.bus_id in used_by_bus:
            used_by_bus[pl.bus_id] += 1
    s_names = await journey.staff_names(auth, {g.staff_profile_id for g in groups})
    learner_names = {p.ref_id: p.name for p in roster if p.kind == "learner"}
    out_buses = [
        TripBusOut(
            id=b.id,
            position=b.position,
            label=b.label,
            seats=b.seats,
            used_seats=used_by_bus.get(b.id, 0),
            vehicle_id=b.vehicle_id,
            student_leader_learner_id=b.student_leader_learner_id,
            student_leader_name=learner_names.get(b.student_leader_learner_id) if b.student_leader_learner_id else None,
            student_leader_min_age=b.student_leader_min_age,
            student_leader_active=b.student_leader_active,
        )
        for b in buses
    ]
    out_groups = [
        TripGroupOut(
            id=g.id,
            bus_id=g.bus_id,
            position=g.position,
            label=g.label,
            staff_profile_id=g.staff_profile_id,
            staff_name=s_names.get(g.staff_profile_id, g.staff_profile_id),
        )
        for g in groups
    ]
    out_placements = [
        TripPlacementOut(
            person_kind=cast(PersonKind, pl.person_kind),
            person_ref_id=pl.person_ref_id,
            name=roster_map[(pl.person_kind, pl.person_ref_id)].name,
            bus_id=pl.bus_id,
            bus_label=bus_by_id[pl.bus_id].label,
            group_id=pl.group_id,
            group_label=group_by_id[pl.group_id].label if pl.group_id and pl.group_id in group_by_id else None,
            effective_at=pl.effective_at,
        )
        for key, pl in current.items()
        if key in roster_map and pl.bus_id in bus_by_id
    ]
    placed_keys = {(p.person_kind, p.person_ref_id) for p in out_placements}
    confirmed_sl = set(
        await db.scalars(
            select(TripJourneyMark.student_leader_mark_id).where(
                TripJourneyMark.trip_id == tv[0],
                TripJourneyMark.trip_version == tv[1],
                TripJourneyMark.student_leader_mark_id.is_not(None),
            )
        )
    )
    cp_names = {
        c.id: c.name
        for c in await db.scalars(
            select(TripJourneyCheckpoint).where(
                TripJourneyCheckpoint.trip_id == tv[0], TripJourneyCheckpoint.trip_version == tv[1]
            )
        )
    }
    sl_marks = list(
        await db.scalars(
            select(TripStudentLeaderMark)
            .where(TripStudentLeaderMark.trip_id == tv[0], TripStudentLeaderMark.trip_version == tv[1])
            .order_by(TripStudentLeaderMark.recorded_at, TripStudentLeaderMark.id)
        )
    )
    pending_marks = [
        PendingLeaderMarkOut(
            id=m.id,
            bus_id=m.bus_id,
            bus_label=bus_by_id[m.bus_id].label,
            checkpoint_id=m.checkpoint_id,
            checkpoint_name=cp_names.get(m.checkpoint_id, m.checkpoint_id),
            rider_learner_id=m.rider_learner_id,
            rider_name=learner_names.get(m.rider_learner_id, m.rider_learner_id),
            event=cast(LeaderEvent, m.event),
            recorded_at=m.recorded_at,
        )
        for m in sl_marks
        if m.id not in confirmed_sl and m.bus_id in bus_by_id
    ]
    return TripGroupsViewOut(
        trip_id=trip.id,
        trip_version=trip.current_version,
        can_manage=can_manage,
        buses=out_buses,
        groups=out_groups,
        placements=out_placements,
        unplaced_count=sum(1 for p in roster if (p.kind, p.ref_id) not in placed_keys),
        pending_leader_marks=pending_marks,
        own_placements=[],
    )


async def get_groups_view(auth: Authorized, trip_id: str) -> TripGroupsViewOut:
    if "\x00" in trip_id:
        raise not_found()
    db = auth.ctx.db
    trip = await db.scalar(select(Trip).where(Trip.id == trip_id))
    if trip is None:
        raise not_found()
    resource = await journey.place(auth, trip)
    active = await staff_id(auth)
    if auth.grants.allows(service.MANAGE, resource) or (
        await journey.is_trip_staff(auth, trip, active) and auth.grants.allows(service.READ, resource)
    ):
        return await build_groups_view(auth, trip)
    if trip.status == "planning" or await db.scalar(service.family(auth).where(Trip.id == trip.id)) is None:
        raise not_found()
    own = set(await db.scalars(own_learners(auth)))
    # Only the student in person, never a guardian, is pointed to the leader list of their bus.
    myself = set(await db.scalars(select(Learner.id).where(Learner.person_id == auth.ctx.person_id)))
    tv = (trip.id, trip.current_version)
    bus_rows = list(await db.scalars(select(TripBus).where(TripBus.trip_id == tv[0], TripBus.trip_version == tv[1])))
    bus_labels = {b.id: b.label for b in bus_rows}
    led = {
        (b.id, b.student_leader_learner_id)
        for b in bus_rows
        if b.student_leader_active and b.student_leader_learner_id in myself and auth.grants.has(LEAD)
    }
    group_labels = {
        g.id: g.label
        for g in await db.scalars(select(TripGroup).where(TripGroup.trip_id == tv[0], TripGroup.trip_version == tv[1]))
    }
    placements = list(
        await db.scalars(
            select(TripPlacement)
            .where(
                TripPlacement.trip_id == tv[0],
                TripPlacement.trip_version == tv[1],
                TripPlacement.person_kind == "learner",
                TripPlacement.person_ref_id.in_(own or {""}),
            )
            .order_by(TripPlacement.effective_at, TripPlacement.id)
        )
    )
    own_out = [
        OwnPlacementOut(
            learner_id=pl.person_ref_id,
            bus_label=bus_labels[pl.bus_id],
            group_label=group_labels.get(pl.group_id) if pl.group_id else None,
            leader_bus_id=pl.bus_id if (pl.bus_id, pl.person_ref_id) in led else None,
        )
        for pl in latest_placements(placements).values()
        if pl.bus_id in bus_labels
    ]
    return TripGroupsViewOut(
        trip_id=trip.id,
        trip_version=trip.current_version,
        can_manage=False,
        buses=[],
        groups=[],
        placements=[],
        unplaced_count=0,
        pending_leader_marks=[],
        own_placements=own_out,
    )
