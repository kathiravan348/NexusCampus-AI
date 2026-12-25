"""M66 overnight stay room planning, night duty assignment and append-only room placements (NEX-833)."""

from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import delete, select

from nexus.core.permissions import Authorized, Resource
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m56.writes import Writer
from nexus.modules.m66 import groups_view, journey, stays_view
from nexus.modules.m66.journey_models import TripJourneyCheckpoint
from nexus.modules.m66.models import Trip, TripStaff
from nexus.modules.m66.stay_models import TripNightDuty, TripRoomPlacement, TripStayRoom
from nexus.modules.m66.stay_schemas import TripRoomPlacementIn, TripStaysPlanIn, TripStaysViewOut


async def _require_stays_manager(auth: Authorized, trip_id: str) -> tuple[Trip, Resource, str]:
    if "\x00" in trip_id:
        raise not_found()
    trip = await auth.ctx.db.scalar(select(Trip).where(Trip.id == trip_id).with_for_update())
    if trip is None:
        raise not_found()
    allowed, active = await groups_view.can_manage_groups(auth, trip)
    if not allowed or active is None:
        raise not_found()
    return trip, await journey.place(auth, trip), active


async def _ensure_stay_checkpoints(auth: Authorized, trip: Trip, active_staff: str, place_label: str) -> None:
    nights, _, _ = await stays_view.trip_nights(auth, trip)
    db = auth.ctx.db
    tv = (trip.id, trip.current_version)
    existing = list(
        await db.scalars(
            select(TripJourneyCheckpoint).where(
                TripJourneyCheckpoint.trip_id == tv[0],
                TripJourneyCheckpoint.trip_version == tv[1],
                TripJourneyCheckpoint.kind.in_(("night_check", "morning_check")),
            )
        )
    )
    existing_keys = {(c.stay_night, c.kind) for c in existing}
    used_pos = set(
        await db.scalars(
            select(TripJourneyCheckpoint.position).where(
                TripJourneyCheckpoint.trip_id == tv[0], TripJourneyCheckpoint.trip_version == tv[1]
            )
        )
    )
    next_pos = max((p for p in used_pos if p >= 100), default=99) + 1
    now = datetime.now(UTC)
    added: list[TripJourneyCheckpoint] = []
    for night in nights:
        for kind, label in (("night_check", f"Night check {night}"), ("morning_check", f"Morning check {night}")):
            if (night, kind) not in existing_keys:
                added.append(
                    TripJourneyCheckpoint(
                        id=f"trip-checkpoint-{uuid4()}",
                        tenant_id=trip.tenant_id,
                        trip_id=trip.id,
                        trip_version=trip.current_version,
                        position=next_pos,
                        kind=kind,
                        name=label,
                        place=place_label,
                        planned_at=None,
                        stay_night=night,
                        created_by_staff_profile_id=active_staff,
                        created_at=now,
                    )
                )
                next_pos += 1
    if added:
        db.add_all(added)
        await db.flush()


async def save_stays_plan(writer: Writer, trip_id: str, body: TripStaysPlanIn) -> TripStaysViewOut:
    auth = writer.auth
    db = auth.ctx.db
    trip, resource, active_staff = await _require_stays_manager(auth, trip_id)
    nights, _, _ = await stays_view.trip_nights(auth, trip)
    night_set = set(nights)
    tv = (trip.id, trip.current_version)
    if body.trip_version != trip.current_version or trip.status in ("completed", "cancelled"):
        raise conflict()

    if body.rooms is not None:
        has_placements = (
            await db.scalar(
                select(TripRoomPlacement.id)
                .where(TripRoomPlacement.trip_id == tv[0], TripRoomPlacement.trip_version == tv[1])
                .limit(1)
            )
            is not None
        )
        if has_placements or trip.status == "running":
            raise conflict()
        await db.execute(delete(TripStayRoom).where(TripStayRoom.trip_id == tv[0], TripStayRoom.trip_version == tv[1]))
        db.add_all(
            [
                TripStayRoom(
                    id=f"trip-room-{uuid4()}",
                    tenant_id=trip.tenant_id,
                    trip_id=trip.id,
                    trip_version=trip.current_version,
                    position=i,
                    stay_place=r.stay_place,
                    label=r.label,
                    beds=r.beds,
                    occupant_kind=r.occupant_kind,
                )
                for i, r in enumerate(body.rooms)
            ]
        )

    staff_set = {
        trip.leader_staff_profile_id,
        *await db.scalars(select(TripStaff.staff_profile_id).where(TripStaff.trip_id == trip.id)),
    }
    for d in body.duties:
        if d.night not in night_set or any(sid not in staff_set for sid in d.staff_profile_ids):
            raise conflict()
    await db.execute(delete(TripNightDuty).where(TripNightDuty.trip_id == tv[0], TripNightDuty.trip_version == tv[1]))
    db.add_all(
        [
            TripNightDuty(
                id=f"trip-night-duty-{uuid4()}",
                tenant_id=trip.tenant_id,
                trip_id=trip.id,
                trip_version=trip.current_version,
                night=d.night,
                position=i,
                staff_profile_id=sid,
            )
            for d in body.duties
            for i, sid in enumerate(d.staff_profile_ids)
        ]
    )
    await db.flush()
    first_place = (
        body.rooms[0].stay_place
        if body.rooms
        else (
            await db.scalar(
                select(TripStayRoom.stay_place)
                .where(TripStayRoom.trip_id == tv[0], TripStayRoom.trip_version == tv[1])
                .order_by(TripStayRoom.position)
                .limit(1)
            )
            or trip.title[:100]
        )
    )
    await _ensure_stay_checkpoints(auth, trip, active_staff, first_place)
    await writer.audit("tripStaysPlan", trip.id, "tripVersion", "rooms", "duties")
    return await stays_view.build_stays_view(auth, trip, resource, active_staff)


async def record_room_placement(writer: Writer, trip_id: str, body: TripRoomPlacementIn) -> TripStaysViewOut:
    auth = writer.auth
    db = auth.ctx.db
    trip, resource, active_staff = await _require_stays_manager(auth, trip_id)
    nights, _, _ = await stays_view.trip_nights(auth, trip)
    tv = (trip.id, trip.current_version)
    if (
        body.trip_version != trip.current_version
        or trip.status in ("completed", "cancelled")
        or body.from_night not in nights
    ):
        raise conflict()
    roster = {(p.kind, p.ref_id) for p in await journey.participants(auth, trip)}
    key = (body.person_kind, body.person_ref_id)
    if key not in roster:
        raise conflict()
    room = await db.scalar(
        select(TripStayRoom).where(
            TripStayRoom.id == body.room_id, TripStayRoom.trip_id == tv[0], TripStayRoom.trip_version == tv[1]
        )
    )
    if room is None:
        raise conflict()
    # Learners and staff/helpers NEVER share a room.
    if (body.person_kind == "learner") != (room.occupant_kind == "learner"):
        raise conflict()

    existing_rows = list(
        await db.scalars(
            select(TripRoomPlacement)
            .where(TripRoomPlacement.trip_id == tv[0], TripRoomPlacement.trip_version == tv[1])
            .order_by(TripRoomPlacement.from_night, TripRoomPlacement.recorded_at, TripRoomPlacement.id)
        )
    )
    prior_on_night = stays_view.placements_for_night(existing_rows, body.from_night).get(key)
    if prior_on_night is not None and prior_on_night.room_id != room.id and body.change_reason is None:
        raise conflict()

    now = datetime.now(UTC)
    candidate = TripRoomPlacement(
        id=f"trip-room-placement-{uuid4()}",
        tenant_id=trip.tenant_id,
        trip_id=trip.id,
        trip_version=trip.current_version,
        person_kind=body.person_kind,
        person_ref_id=body.person_ref_id,
        room_id=room.id,
        from_night=body.from_night,
        change_reason=body.change_reason,
        recorded_at=now,
        recorded_by_staff_profile_id=active_staff,
    )
    simulated = [*existing_rows, candidate]
    for night in nights:
        if night < body.from_night:
            continue
        night_map = stays_view.placements_for_night(simulated, night)
        used = sum(1 for k, pl in night_map.items() if k in roster and pl.room_id == room.id)
        if used > room.beds:
            raise conflict()

    db.add(candidate)
    await db.flush()
    await _ensure_stay_checkpoints(auth, trip, active_staff, room.stay_place)
    await writer.audit("tripRoomPlacement", candidate.id, "tripId", "personKind", "roomId", "fromNight", "changeReason")
    return await stays_view.build_stays_view(auth, trip, resource, active_staff)
