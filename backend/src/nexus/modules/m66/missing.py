"""M66 missing-learner cases: auto-open on short counts, family call, close and M85 escalation (NEX-834)."""

from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import func, or_, select

from nexus.core.entitlements import module_enabled
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m56.writes import Writer
from nexus.modules.m66 import groups_view, journey, movements
from nexus.modules.m66.journey_models import TripJourneyCheckpoint, TripJourneyMark
from nexus.modules.m66.journey_schemas import JourneyMarkIn
from nexus.modules.m66.models import Trip
from nexus.modules.m66.movement_models import (
    TripMissingCase,
    TripMissingCaseAction,
    TripMovementSetting,
)
from nexus.modules.m66.movement_schemas import (
    MissingSettingIn,
    TripMissingActionIn,
    TripMissingEscalateIn,
    TripMovementsViewOut,
)
from nexus.modules.m85 import service as m85_service
from nexus.modules.m85 import write_router as m85_write_router
from nexus.modules.m85 import writes as m85_writes
from nexus.modules.m85.models import EmergencyEvent


async def update_missing_setting(writer: Writer, trip_id: str, body: MissingSettingIn) -> TripMovementsViewOut:
    if writer.staff_id is None:
        raise forbidden()
    auth = writer.auth
    db = auth.ctx.db
    trip, resource, active_staff = await journey.scoped_trip(auth, trip_id, lock=True, require_record=True)
    can_manage, _ = await groups_view.can_manage_groups(auth, trip)
    if not can_manage:
        raise forbidden()
    if trip.status in ("completed", "cancelled"):
        raise conflict()
    now = datetime.now(UTC)
    existing = await db.scalar(select(TripMovementSetting).where(TripMovementSetting.trip_id == trip.id))
    if existing is None:
        db.add(
            TripMovementSetting(
                tenant_id=trip.tenant_id,
                trip_id=trip.id,
                missing_alert_minutes=body.missing_alert_minutes,
                updated_at=now,
                updated_by_staff_profile_id=writer.staff_id,
            )
        )
    else:
        existing.missing_alert_minutes = body.missing_alert_minutes
        existing.updated_at = now
        existing.updated_by_staff_profile_id = writer.staff_id
    await db.flush()
    await writer.audit("tripMovementSetting", trip.id, "missingAlertMinutes")
    return await movements.build_movements_view(auth, trip, resource, active_staff)


async def ensure_case_for_short_mark(
    writer: Writer, trip: Trip, cp: TripJourneyCheckpoint, body: JourneyMarkIn
) -> TripMissingCase:
    """Create one open missing case when a person is marked missing; idempotent on replay."""
    assert writer.staff_id is not None
    db = writer.auth.ctx.db
    existing_by_client = await db.scalar(select(TripMissingCase).where(TripMissingCase.client_id == body.client_id))
    if existing_by_client is not None:
        return existing_by_client

    # If an open case already exists for this person on this trip version, reuse it (one case, not two).
    cases = list(
        await db.scalars(
            select(TripMissingCase)
            .where(
                TripMissingCase.trip_id == trip.id,
                TripMissingCase.trip_version == trip.current_version,
                TripMissingCase.person_kind == body.person_kind,
                TripMissingCase.person_ref_id == body.person_ref_id,
            )
            .order_by(TripMissingCase.opened_at.desc(), TripMissingCase.id.desc())
        )
    )
    if cases:
        closed_at = {
            case_id: at
            for case_id, at in await db.execute(
                select(TripMissingCaseAction.case_id, TripMissingCaseAction.at).where(
                    TripMissingCaseAction.case_id.in_([c.id for c in cases]),
                    TripMissingCaseAction.kind.in_(("closed_found", "closed_emergency")),
                )
            )
        }
        for c in cases:
            # An offline mark made before the case was closed belongs to that case, not to a new one.
            if c.id not in closed_at or body.recorded_at <= closed_at[c.id]:
                return c

    # Find last confirmed present mark for this person on this trip version.
    last_present = (
        await db.execute(
            select(TripJourneyMark, TripJourneyCheckpoint.position)
            .join(TripJourneyCheckpoint, TripJourneyCheckpoint.id == TripJourneyMark.checkpoint_id)
            .where(
                TripJourneyMark.trip_id == trip.id,
                TripJourneyMark.trip_version == trip.current_version,
                TripJourneyMark.person_kind == body.person_kind,
                TripJourneyMark.person_ref_id == body.person_ref_id,
                TripJourneyMark.status == "present",
                TripJourneyMark.recorded_at <= body.recorded_at,
            )
            .order_by(
                TripJourneyCheckpoint.position.desc(),
                TripJourneyMark.recorded_at.desc(),
                TripJourneyMark.id.desc(),
            )
            .limit(1)
        )
    ).first()
    last_mark = last_present[0] if last_present is not None else None

    row = TripMissingCase(
        id=f"trip-missing-case-{uuid4()}",
        tenant_id=trip.tenant_id,
        trip_id=trip.id,
        trip_version=trip.current_version,
        checkpoint_id=cp.id,
        person_kind=body.person_kind,
        person_ref_id=body.person_ref_id,
        opened_at=body.recorded_at,
        opened_by_staff_profile_id=writer.staff_id,
        last_confirmed_checkpoint_id=last_mark.checkpoint_id if last_mark else None,
        last_confirmed_at=last_mark.recorded_at if last_mark else None,
        last_confirmed_by_staff_profile_id=last_mark.recorded_by_staff_profile_id if last_mark else None,
        client_id=body.client_id,
        device_id=body.device_id,
    )
    db.add(row)
    await db.flush()
    await writer.audit("tripMissingCase", row.id, "tripId", "tripVersion", "checkpointId", "personKind", "openedAt")
    return row


async def _load_case(writer: Writer, case_id: str) -> tuple[TripMissingCase, Trip, list[TripMissingCaseAction]]:
    if "\x00" in case_id:
        raise not_found()
    db = writer.auth.ctx.db
    case = await db.scalar(select(TripMissingCase).where(TripMissingCase.id == case_id))
    if case is None:
        raise not_found()
    trip, _, _ = await journey.scoped_trip(writer.auth, case.trip_id, lock=True, require_record=True)
    actions = list(
        await db.scalars(
            select(TripMissingCaseAction)
            .where(TripMissingCaseAction.case_id == case.id)
            .order_by(TripMissingCaseAction.at, TripMissingCaseAction.id)
        )
    )
    return case, trip, actions


async def record_missing_action(
    writer: Writer, case_id: str, body: TripMissingActionIn
) -> tuple[TripMovementsViewOut, bool]:
    if writer.staff_id is None:
        raise forbidden()
    auth = writer.auth
    db = auth.ctx.db
    lock_key = f"m66:mact:{auth.ctx.tenant.tenant_id}:{body.client_id}"
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(lock_key, 0))))

    existing = await db.scalar(select(TripMissingCaseAction).where(TripMissingCaseAction.client_id == body.client_id))
    if existing is not None:
        case = await db.scalar(select(TripMissingCase).where(TripMissingCase.id == existing.case_id))
        if case is None:
            raise not_found()
        trip, resource, active_staff = await journey.scoped_trip(auth, case.trip_id, require_record=True)
        if (
            existing.case_id,
            existing.kind,
            existing.actor_staff_profile_id,
            existing.at,
            existing.checkpoint_id,
            existing.device_id,
        ) != (
            case_id,
            body.kind,
            writer.staff_id,
            body.at,
            body.checkpoint_id,
            body.device_id,
        ):
            raise conflict()
        return await movements.build_movements_view(auth, trip, resource, active_staff), False

    case, trip, actions = await _load_case(writer, case_id)
    trip, resource, active_staff = await journey.scoped_trip(auth, trip.id, require_record=True)
    if body.at > datetime.now(UTC) or body.at < case.opened_at:
        raise conflict()
    if any(a.kind in ("closed_found", "closed_emergency") for a in actions):
        raise conflict()

    emergency_event_id: str | None = None
    if body.kind == "family_call_claimed":
        if any(a.kind in ("family_call_claimed", "family_call_made") for a in actions):
            raise conflict()
    elif body.kind == "family_call_made":
        claimed = next((a for a in actions if a.kind == "family_call_claimed"), None)
        if claimed is None or claimed.actor_staff_profile_id != writer.staff_id:
            raise conflict()
        if any(a.kind == "family_call_made" for a in actions):
            raise conflict()
    elif body.kind == "closed_found":
        assert body.checkpoint_id is not None
        cp = await db.scalar(
            select(TripJourneyCheckpoint).where(
                TripJourneyCheckpoint.id == body.checkpoint_id,
                TripJourneyCheckpoint.trip_id == trip.id,
                TripJourneyCheckpoint.trip_version == case.trip_version,
            )
        )
        if cp is None:
            raise not_found()
    elif body.kind == "closed_emergency":
        linked = next((a for a in actions if a.kind == "emergency_linked"), None)
        if linked is None or linked.emergency_event_id is None:
            raise conflict()
        emergency_event_id = linked.emergency_event_id

    row = TripMissingCaseAction(
        id=f"trip-missing-action-{uuid4()}",
        tenant_id=trip.tenant_id,
        case_id=case.id,
        kind=body.kind,
        actor_staff_profile_id=writer.staff_id,
        at=body.at,
        checkpoint_id=body.checkpoint_id,
        emergency_event_id=emergency_event_id,
        client_id=body.client_id,
        device_id=body.device_id,
    )
    db.add(row)
    await db.flush()
    await writer.audit("tripMissingCaseAction", row.id, "caseId", "kind", "at")
    return await movements.build_movements_view(auth, trip, resource, active_staff), True


async def escalate_missing_case(writer: Writer, case_id: str, body: TripMissingEscalateIn) -> TripMovementsViewOut:
    """Start a real M85 emergency or link an already active campus emergency after two confirmations."""
    if writer.staff_id is None:
        raise forbidden()
    auth = writer.auth
    db = auth.ctx.db
    if not await module_enabled(db, auth.ctx.tenant.tenant_id, "M85") or not auth.grants.has(m85_service.MANAGE):
        raise forbidden()

    case, trip, actions = await _load_case(writer, case_id)
    trip, resource, active_staff = await journey.scoped_trip(auth, trip.id, require_record=True)
    if any(a.kind in ("closed_found", "closed_emergency", "emergency_linked") for a in actions):
        raise conflict()

    active_event = await db.scalar(
        select(EmergencyEvent)
        .where(
            EmergencyEvent.status == "active",
            or_(EmergencyEvent.campus_id.is_(None), EmergencyEvent.campus_id == trip.campus_id),
        )
        .order_by(EmergencyEvent.started_at.desc(), EmergencyEvent.id)
        .limit(1)
    )
    if active_event is not None:
        event_id = active_event.id
    else:
        m85_writer = m85_writes.Writer(auth, writer.staff_id)
        event_in = m85_write_router.EventIn.model_validate(
            {
                "campusId": trip.campus_id,
                "kind": "other",
                "mode": "real",
                "title": "Trip missing person emergency",
                "clientId": str(body.client_id),
                "deviceId": body.device_id,
            }
        )
        event, _ = await m85_writes.start(m85_writer, event_in)
        event_id = event.id

    row = TripMissingCaseAction(
        id=f"trip-missing-action-{uuid4()}",
        tenant_id=trip.tenant_id,
        case_id=case.id,
        kind="emergency_linked",
        actor_staff_profile_id=writer.staff_id,
        at=datetime.now(UTC),
        checkpoint_id=None,
        emergency_event_id=event_id,
        client_id=body.client_id,
        device_id=body.device_id,
    )
    db.add(row)
    await db.flush()
    await writer.audit("tripMissingCaseAction", row.id, "caseId", "kind", "emergencyEventId", "at")
    return await movements.build_movements_view(auth, trip, resource, active_staff)
