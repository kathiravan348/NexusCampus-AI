"""M66 journey checkpoint planning, append-only marks and departure clearance writes."""

from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import delete, func, select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m56.writes import Writer
from nexus.modules.m66 import (
    journey,
    journey_checks,
    journey_groups,
    messages,
    missing,
    movements,
    stays_view,
    travel_checkpoints,
    travel_view,
)
from nexus.modules.m66.group_models import TripStudentLeaderMark
from nexus.modules.m66.journey_models import (
    STAY_KINDS,
    TripJourneyCheckpoint,
    TripJourneyClearance,
    TripJourneyHelper,
    TripJourneyMark,
)
from nexus.modules.m66.journey_schemas import (
    JourneyClearanceIn,
    JourneyMarkIn,
    JourneyPlanIn,
    JourneyViewOut,
)
from nexus.modules.m66.movement_models import TripMissingCase, TripMovement


async def _seal_reason(cipher: FieldCipher, tenant_id: str, value: str) -> str:
    try:
        return await cipher.encrypt(key_name(tenant_id, "tenant_data"), journey.REASON_FIELD, value)
    except KeyDestroyed:
        raise conflict() from None


async def save_plan(writer: Writer, trip_id: str, body: JourneyPlanIn) -> JourneyViewOut:
    if writer.staff_id is None:
        raise forbidden()
    auth = writer.auth
    db = auth.ctx.db
    trip, resource, active_staff = await journey.scoped_trip(auth, trip_id, lock=True, require_manage=True)
    if (
        body.trip_version != trip.current_version
        or trip.status in ("running", "completed", "cancelled")
        or await db.scalar(
            select(TripJourneyMark.id)
            .where(TripJourneyMark.trip_id == trip.id, TripJourneyMark.trip_version == trip.current_version)
            .limit(1)
        )
        is not None
        or await db.scalar(
            select(TripJourneyClearance.id)
            .where(TripJourneyClearance.trip_id == trip.id, TripJourneyClearance.trip_version == trip.current_version)
            .limit(1)
        )
        is not None
        # A student leader's waiting mark names a checkpoint of this plan too.
        or await db.scalar(
            select(TripStudentLeaderMark.id)
            .where(TripStudentLeaderMark.trip_id == trip.id, TripStudentLeaderMark.trip_version == trip.current_version)
            .limit(1)
        )
        is not None
        or await db.scalar(
            select(TripMovement.id)
            .where(TripMovement.trip_id == trip.id, TripMovement.trip_version == trip.current_version)
            .limit(1)
        )
        is not None
        or await db.scalar(
            select(TripMissingCase.id)
            .where(TripMissingCase.trip_id == trip.id, TripMissingCase.trip_version == trip.current_version)
            .limit(1)
        )
        is not None
    ):
        raise conflict()

    linked_stops = await travel_checkpoints.release_links(writer, trip)
    await db.execute(
        delete(TripJourneyCheckpoint).where(
            TripJourneyCheckpoint.trip_id == trip.id,
            TripJourneyCheckpoint.trip_version == trip.current_version,
            TripJourneyCheckpoint.kind.not_in(STAY_KINDS),
        )
    )
    await db.execute(
        delete(TripJourneyHelper).where(
            TripJourneyHelper.trip_id == trip.id, TripJourneyHelper.trip_version == trip.current_version
        )
    )
    now = datetime.now(UTC)
    db.add_all(
        [
            TripJourneyCheckpoint(
                id=f"trip-checkpoint-{uuid4()}",
                tenant_id=trip.tenant_id,
                trip_id=trip.id,
                trip_version=trip.current_version,
                position=i,
                kind=cp.kind,
                name=cp.name,
                place=cp.place,
                planned_at=cp.planned_at,
                created_by_staff_profile_id=writer.staff_id,
                created_at=now,
            )
            for i, cp in enumerate(body.checkpoints)
        ]
    )
    db.add_all(
        [
            TripJourneyHelper(
                id=f"trip-helper-{uuid4()}",
                tenant_id=trip.tenant_id,
                trip_id=trip.id,
                trip_version=trip.current_version,
                position=i,
                name=helper.name,
                role_label=helper.role_label,
            )
            for i, helper in enumerate(body.helpers)
        ]
    )
    await db.flush()
    await travel_checkpoints.restore_links(writer, trip, linked_stops)
    await writer.audit("tripJourneyPlan", trip.id, "tripVersion", "checkpoints", "helpers")
    return await journey.build_view(auth, trip, resource, active_staff)


async def record_mark(writer: Writer, body: JourneyMarkIn) -> tuple[JourneyViewOut, bool]:
    if writer.staff_id is None:
        raise forbidden()
    auth = writer.auth
    db = auth.ctx.db
    await journey.scoped_trip(auth, body.trip_id, require_record=True)
    lock_key = f"m66:jmark:{auth.ctx.tenant.tenant_id}:{body.client_id}"
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(lock_key, 0))))
    trip, resource, active_staff = await journey.scoped_trip(auth, body.trip_id, lock=True, require_record=True)

    existing = await db.scalar(select(TripJourneyMark).where(TripJourneyMark.client_id == body.client_id))
    if existing is not None:
        await journey.scoped_trip(auth, existing.trip_id, require_record=True)
        if (
            existing.trip_id,
            existing.trip_version,
            existing.checkpoint_id,
            existing.person_kind,
            existing.person_ref_id,
            existing.status,
            existing.recorded_at,
            existing.recorded_by_staff_profile_id,
            existing.device_id,
            existing.bus_id,
            existing.group_id,
        ) != (
            trip.id,
            body.trip_version,
            body.checkpoint_id,
            body.person_kind,
            body.person_ref_id,
            body.status,
            body.recorded_at,
            writer.staff_id,
            body.device_id,
            body.bus_id,
            body.group_id,
        ):
            raise conflict()
        return await journey.build_view(auth, trip, resource, active_staff), False

    if (
        body.recorded_at > datetime.now(UTC)
        or trip.status not in ("confirmed", "running")
        or body.trip_version != trip.current_version
    ):
        raise conflict()

    cp = await db.scalar(
        select(TripJourneyCheckpoint).where(
            TripJourneyCheckpoint.id == body.checkpoint_id, TripJourneyCheckpoint.trip_id == trip.id
        )
    )
    if cp is None:
        raise not_found()
    if cp.trip_version != trip.current_version:
        raise conflict()
    await stays_view.require_night_check_actor(auth, trip, resource, cp, writer.staff_id)
    if cp.kind == "departure" and not await travel_view.buses_ready_for_departure(auth, trip):
        raise conflict()

    full_roster = await journey.participants(auth, trip)
    all_cps = list(
        await db.scalars(
            select(TripJourneyCheckpoint)
            .where(TripJourneyCheckpoint.trip_id == trip.id, TripJourneyCheckpoint.trip_version == trip.current_version)
            .order_by(TripJourneyCheckpoint.position)
        )
    )
    trip_movements = await movements.load_movements(auth, trip)
    expected_roster = movements.expected_at_checkpoint(
        full_roster, all_cps, trip_movements, cp, {}, None, as_of=body.recorded_at
    )
    roster = {(p.kind, p.ref_id) for p in expected_roster}
    if (body.person_kind, body.person_ref_id) not in roster:
        raise conflict()
    await journey_groups.validate_mark_bus_group(
        auth, trip, body.person_kind, body.person_ref_id, body.bus_id, body.group_id, body.recorded_at
    )

    row = TripJourneyMark(
        id=f"trip-journey-mark-{uuid4()}",
        tenant_id=trip.tenant_id,
        recorded_by_staff_profile_id=writer.staff_id,
        **body.model_dump(),
    )
    db.add(row)
    await db.flush()
    if body.status == "missing":
        await missing.ensure_case_for_short_mark(writer, trip, cp, body)
    await messages.notify(writer, trip, cp)
    await writer.audit(
        "tripJourneyMark", row.id, "tripId", "tripVersion", "checkpointId", "personKind", "status", "recordedAt"
    )
    return await journey.build_view(auth, trip, resource, active_staff), True


async def record_clearance(
    writer: Writer, body: JourneyClearanceIn, cipher: FieldCipher
) -> tuple[JourneyViewOut, bool]:
    if writer.staff_id is None:
        raise forbidden()
    auth = writer.auth
    db = auth.ctx.db
    await journey.scoped_trip(auth, body.trip_id, require_record=True)
    lock_key = f"m66:jclear:{auth.ctx.tenant.tenant_id}:{body.client_id}"
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(lock_key, 0))))
    trip, resource, active_staff = await journey.scoped_trip(auth, body.trip_id, lock=True, require_record=True)

    existing = await db.scalar(select(TripJourneyClearance).where(TripJourneyClearance.client_id == body.client_id))
    if existing is not None:
        await journey.scoped_trip(auth, existing.trip_id, require_record=True)
        existing_exc = {(str(item["kind"]), str(item["refId"])) for item in existing.excepted_people}
        body_exc = {(p.kind, p.ref_id) for p in body.excepted_people}
        existing_reason = await journey_checks.unseal_reason(cipher, trip.tenant_id, existing.reason)
        if (
            existing.trip_id,
            existing.trip_version,
            existing.checkpoint_id,
            existing.cleared_by_staff_profile_id,
            existing.cleared_at,
            existing.device_id,
            existing_exc,
            existing_reason,
        ) != (
            trip.id,
            body.trip_version,
            body.checkpoint_id,
            writer.staff_id,
            body.cleared_at,
            body.device_id,
            body_exc,
            body.reason,
        ):
            raise conflict()
        return await journey.build_view(auth, trip, resource, active_staff), False

    if (
        body.cleared_at > datetime.now(UTC)
        or trip.status not in ("confirmed", "running")
        or body.trip_version != trip.current_version
    ):
        raise conflict()

    cp = await db.scalar(
        select(TripJourneyCheckpoint).where(
            TripJourneyCheckpoint.id == body.checkpoint_id, TripJourneyCheckpoint.trip_id == trip.id
        )
    )
    if cp is None:
        raise not_found()
    if cp.trip_version != trip.current_version:
        raise conflict()
    await stays_view.require_night_check_actor(auth, trip, resource, cp, writer.staff_id)
    if cp.kind == "departure" and not await travel_view.buses_ready_for_departure(auth, trip):
        raise conflict()

    if body.excepted_people and writer.staff_id != trip.leader_staff_profile_id:
        raise forbidden()

    full_roster = await journey.participants(auth, trip)
    all_cps = list(
        await db.scalars(
            select(TripJourneyCheckpoint)
            .where(TripJourneyCheckpoint.trip_id == trip.id, TripJourneyCheckpoint.trip_version == trip.current_version)
            .order_by(TripJourneyCheckpoint.position)
        )
    )
    marks = list(
        await db.scalars(
            select(TripJourneyMark)
            .where(TripJourneyMark.checkpoint_id == cp.id)
            .order_by(TripJourneyMark.recorded_at, TripJourneyMark.id)
        )
    )
    latest = journey.latest_marks(marks)
    trip_movements = await movements.load_movements(auth, trip)
    roster = movements.expected_at_checkpoint(
        full_roster, all_cps, trip_movements, cp, latest, None, as_of=body.cleared_at
    )
    expected_keys = {(p.kind, p.ref_id) for p in roster}
    excepted_keys = {(p.kind, p.ref_id) for p in body.excepted_people}
    if not excepted_keys <= expected_keys:
        raise conflict()

    unconfirmed = {
        (p.kind, p.ref_id)
        for p in roster
        if (m := latest.get((cp.id, p.kind, p.ref_id))) is None or m.status != "present"
    }
    if not unconfirmed <= excepted_keys:
        raise conflict()

    sealed = await _seal_reason(cipher, trip.tenant_id, body.reason) if body.reason is not None else None
    row = TripJourneyClearance(
        id=f"trip-journey-clearance-{uuid4()}",
        tenant_id=trip.tenant_id,
        trip_id=trip.id,
        trip_version=trip.current_version,
        checkpoint_id=cp.id,
        cleared_by_staff_profile_id=writer.staff_id,
        cleared_at=body.cleared_at,
        excepted_people=[p.model_dump(mode="json", by_alias=True) for p in body.excepted_people],
        reason=sealed,
        client_id=body.client_id,
        device_id=body.device_id,
    )
    db.add(row)
    await db.flush()
    await messages.notify(writer, trip, cp)
    await writer.audit(
        "tripJourneyClearance", row.id, "tripId", "tripVersion", "checkpointId", "clearedAt", "exceptedPeople", "reason"
    )
    return await journey.build_view(auth, trip, resource, active_staff), True
