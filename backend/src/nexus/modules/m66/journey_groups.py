"""M66 journey checkpoint bus/group breakdowns and mark scope checks (NEX-832)."""

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select

from nexus.core.permissions import Authorized
from nexus.modules.m47.service import conflict
from nexus.modules.m66 import journey
from nexus.modules.m66.group_models import TripBus, TripGroup, TripPlacement
from nexus.modules.m66.journey_group_schemas import latest_placements
from nexus.modules.m66.journey_models import TripJourneyMark
from nexus.modules.m66.journey_schemas import (
    JourneyBusCountOut,
    JourneyGroupCountOut,
    JourneyParticipantOut,
    JourneyUnplacedCountOut,
)
from nexus.modules.m66.models import Trip


async def validate_mark_bus_group(
    auth: Authorized,
    trip: Trip,
    person_kind: str,
    person_ref_id: str,
    bus_id: str | None,
    group_id: str | None,
    recorded_at: datetime,
) -> None:
    if bus_id is None and group_id is None:
        return
    db = auth.ctx.db
    tv = (trip.id, trip.current_version)
    if bus_id is not None:
        bus = await db.scalar(
            select(TripBus.id).where(TripBus.id == bus_id, TripBus.trip_id == tv[0], TripBus.trip_version == tv[1])
        )
        if bus is None:
            raise conflict()
    if group_id is not None:
        group = await db.scalar(
            select(TripGroup).where(
                TripGroup.id == group_id, TripGroup.trip_id == tv[0], TripGroup.trip_version == tv[1]
            )
        )
        if group is None or (bus_id is not None and group.bus_id != bus_id):
            raise conflict()
    placements = list(
        await db.scalars(
            select(TripPlacement)
            .where(TripPlacement.trip_id == tv[0], TripPlacement.trip_version == tv[1])
            .order_by(TripPlacement.effective_at, TripPlacement.id)
        )
    )
    # An offline count may arrive after a move: it is right when it fits the placement of its own time or today's.
    key = (person_kind, person_ref_id)
    fits = [
        pl
        for pl in (latest_placements(placements, before=recorded_at).get(key), latest_placements(placements).get(key))
        if pl is not None and (bus_id is None or pl.bus_id == bus_id) and (group_id is None or pl.group_id == group_id)
    ]
    if not fits:
        raise conflict()


@dataclass(frozen=True)
class TripAssignments:
    """The buses, groups and placements of one trip version, read once for every checkpoint."""

    buses: list[TripBus]
    groups: list[TripGroup]
    placements: list[TripPlacement]
    staff_names: dict[str, str]


# Night and morning checks are counted by room, never by bus.
NO_ASSIGNMENTS = TripAssignments([], [], [], {})
Assignment = tuple[str, str, str | None, str | None]


async def load_assignments(auth: Authorized, trip: Trip) -> TripAssignments:
    db = auth.ctx.db
    tv = (trip.id, trip.current_version)
    buses = list(
        await db.scalars(
            select(TripBus).where(TripBus.trip_id == tv[0], TripBus.trip_version == tv[1]).order_by(TripBus.position)
        )
    )
    if not buses:
        return NO_ASSIGNMENTS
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
    s_names = await journey.staff_names(auth, {g.staff_profile_id for g in groups})
    return TripAssignments(buses, groups, placements, s_names)


def checkpoint_breakdowns(
    data: TripAssignments,
    roster: list[JourneyParticipantOut],
    marks_map: dict[tuple[str, str, str], TripJourneyMark],
    cp_id: str,
    cutoff: datetime | None,
) -> tuple[
    dict[tuple[str, str], Assignment],
    list[JourneyBusCountOut],
    list[JourneyGroupCountOut],
    JourneyUnplacedCountOut | None,
]:
    buses, groups, s_names = data.buses, data.groups, data.staff_names
    if not buses:
        return {}, [], [], None
    current = latest_placements(data.placements, before=cutoff)
    bus_by_id, group_by_id = {b.id: b for b in buses}, {g.id: g for g in groups}
    assign: dict[tuple[str, str], Assignment] = {}
    for p in roster:
        pl, mark = current.get((p.kind, p.ref_id)), marks_map.get((cp_id, p.kind, p.ref_id))
        bus_id, group_id = (pl.bus_id, pl.group_id) if pl else (None, None)
        # A person already counted here stays on the bus they were counted on, whatever moves come later.
        if mark is not None and mark.bus_id is not None:
            group_id = mark.group_id or (group_id if bus_id == mark.bus_id else None)
            bus_id = mark.bus_id
        if bus_id is not None and bus_id in bus_by_id:
            g = group_by_id.get(group_id) if group_id else None
            assign[(p.kind, p.ref_id)] = (
                bus_id,
                bus_by_id[bus_id].label,
                g.id if g else None,
                g.label if g else None,
            )

    def _conf(members: list[JourneyParticipantOut]) -> int:
        return sum(
            1 for p in members if (m := marks_map.get((cp_id, p.kind, p.ref_id))) is not None and m.status == "present"
        )

    bus_counts = [
        JourneyBusCountOut(
            bus_id=b.id,
            label=b.label,
            expected_count=len(ms := [p for p in roster if assign.get((p.kind, p.ref_id), (None,))[0] == b.id]),
            confirmed_count=(c := _conf(ms)),
            missing_count=len(ms) - c,
        )
        for b in buses
    ]
    group_counts = [
        JourneyGroupCountOut(
            group_id=g.id,
            bus_id=g.bus_id,
            label=g.label,
            staff_name=s_names.get(g.staff_profile_id, g.staff_profile_id),
            expected_count=len(
                ms := [p for p in roster if assign.get((p.kind, p.ref_id), (None, None, None))[2] == g.id]
            ),
            confirmed_count=(c := _conf(ms)),
            missing_count=len(ms) - c,
        )
        for g in groups
    ]
    unplaced = [p for p in roster if (p.kind, p.ref_id) not in assign]
    u_conf = _conf(unplaced)
    unplaced_out = JourneyUnplacedCountOut(
        expected_count=len(unplaced), confirmed_count=u_conf, missing_count=len(unplaced) - u_conf
    )
    return assign, bus_counts, group_counts, unplaced_out
