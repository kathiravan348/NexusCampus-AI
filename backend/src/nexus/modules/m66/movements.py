"""M66 trip movements: expected-roster rules, writes and combined view (NEX-834)."""

from datetime import UTC, datetime
from typing import Literal, cast
from uuid import uuid4

from sqlalchemy import func, or_, select

from nexus.core.entitlements import module_enabled
from nexus.core.permissions import Authorized, Resource
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m14 import collectors
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m66 import groups_view, journey, movement_checks, service
from nexus.modules.m66.journey_models import TripJourneyCheckpoint, TripJourneyClearance, TripJourneyMark
from nexus.modules.m66.journey_schemas import JourneyParticipantOut, PersonKind
from nexus.modules.m66.models import Trip, TripLearner, TripStaff
from nexus.modules.m66.movement_models import (
    TripMissingCase,
    TripMissingCaseAction,
    TripMovement,
    TripMovementSetting,
)
from nexus.modules.m66.movement_schemas import (
    DEFAULT_ALERT_MINUTES,
    MISSING_STEPS,
    HandoverCollectorKind,
    HandoverVerification,
    MissingCaseStatus,
    MovementKind,
    TripAllowedCollectorOut,
    TripCallContactOut,
    TripLearnerAgeOut,
    TripMissingCaseOut,
    TripMovementIn,
    TripMovementOut,
    TripMovementsViewOut,
)
from nexus.modules.m66.schemas import Status
from nexus.modules.m85 import service as m85_service
from nexus.modules.m85.models import EmergencyEvent


async def load_movements(auth: Authorized, trip: Trip) -> list[TripMovement]:
    return list(
        await auth.ctx.db.scalars(
            select(TripMovement)
            .where(TripMovement.trip_id == trip.id, TripMovement.trip_version == trip.current_version)
            .order_by(TripMovement.recorded_at, TripMovement.id)
        )
    )


def expected_at_checkpoint(
    roster: list[JourneyParticipantOut],
    checkpoints: list[TripJourneyCheckpoint],
    trip_movements: list[TripMovement],
    checkpoint: TripJourneyCheckpoint,
    marks_map: dict[tuple[str, str, str], TripJourneyMark],
    clearance: TripJourneyClearance | None,
    *,
    as_of: datetime | None = None,
) -> list[JourneyParticipantOut]:
    if not trip_movements:
        return roster
    cp_pos = {c.id: c.position for c in checkpoints}
    cutoff = clearance.cleared_at if clearance is not None else as_of
    out: list[JourneyParticipantOut] = []
    for p in roster:
        events: list[tuple[int, datetime, str, str, str]] = []
        for m in trip_movements:
            pos = cp_pos.get(m.checkpoint_id)
            if pos is None or pos > checkpoint.position:
                continue
            if cutoff is not None and m.recorded_at > cutoff:
                continue
            if (m.person_kind, m.person_ref_id) == (p.kind, p.ref_id):
                events.append((pos, m.recorded_at, m.id, m.checkpoint_id, m.kind))
            elif p.kind == "staff" and m.kind == "hospital" and m.accompanying_staff_profile_id == p.ref_id:
                events.append((pos, m.recorded_at, m.id, m.checkpoint_id, "hospital"))
        events.sort(key=lambda item: (item[0], item[1], item[2]))
        expected = True
        mark = marks_map.get((checkpoint.id, p.kind, p.ref_id))
        for _, rec_at, _, cp_id, kind in events:
            if (
                kind in ("handed_over", "hospital")
                and cp_id == checkpoint.id
                and mark is not None
                and mark.recorded_at < rec_at
            ):
                continue
            expected = kind in ("joined", "returned")
        if expected:
            out.append(p)
    return out


async def _staff_call_list(auth: Authorized, trip: Trip) -> list[TripCallContactOut]:
    db = auth.ctx.db
    other_ids = list(
        await db.scalars(
            select(TripStaff.staff_profile_id).where(TripStaff.trip_id == trip.id).order_by(TripStaff.position)
        )
    )
    ordered = [trip.leader_staff_profile_id, *(sid for sid in other_ids if sid != trip.leader_staff_profile_id)]
    rows = await db.execute(
        select(RoleProfile.id, Person)
        .join(Person, Person.id == RoleProfile.person_id)
        .where(RoleProfile.id.in_(ordered))
    )
    by_id = {rp_id: person for rp_id, person in rows}
    return [
        TripCallContactOut(
            staff_profile_id=sid,
            name=journey.person_name(by_id[sid]) if sid in by_id else sid,
            role="leader" if sid == trip.leader_staff_profile_id else "staff",
            phone=by_id[sid].phone if sid in by_id else None,
        )
        for sid in ordered
    ]


def _case_out(
    c: TripMissingCase,
    c_actions: list[TripMissingCaseAction],
    cp_names: dict[str, str],
    roster_names: dict[tuple[str, str], str],
    s_names: dict[str, str],
) -> TripMissingCaseOut:
    claimed = next((a for a in c_actions if a.kind == "family_call_claimed"), None)
    made = next((a for a in c_actions if a.kind == "family_call_made"), None)
    linked = next((a for a in c_actions if a.kind == "emergency_linked"), None)
    closed = next((a for a in c_actions if a.kind in ("closed_found", "closed_emergency")), None)
    status: MissingCaseStatus = (
        "found"
        if closed and closed.kind == "closed_found"
        else "handed_to_emergency"
        if closed and closed.kind == "closed_emergency"
        else "open"
    )
    return TripMissingCaseOut(
        id=c.id,
        checkpoint_id=c.checkpoint_id,
        checkpoint_name=cp_names.get(c.checkpoint_id, c.checkpoint_id),
        person_kind=cast(PersonKind, c.person_kind),
        person_ref_id=c.person_ref_id,
        person_name=roster_names.get((c.person_kind, c.person_ref_id), c.person_ref_id),
        status=status,
        opened_at=c.opened_at,
        opened_by_staff_profile_id=c.opened_by_staff_profile_id,
        opened_by_name=s_names.get(c.opened_by_staff_profile_id, c.opened_by_staff_profile_id),
        last_confirmed_checkpoint_id=c.last_confirmed_checkpoint_id,
        last_confirmed_checkpoint_name=(
            cp_names.get(c.last_confirmed_checkpoint_id, c.last_confirmed_checkpoint_id)
            if c.last_confirmed_checkpoint_id
            else None
        ),
        last_confirmed_at=c.last_confirmed_at,
        last_confirmed_by_name=(
            s_names.get(c.last_confirmed_by_staff_profile_id, c.last_confirmed_by_staff_profile_id)
            if c.last_confirmed_by_staff_profile_id
            else None
        ),
        family_call_staff_profile_id=claimed.actor_staff_profile_id if claimed else None,
        family_call_staff_name=(
            s_names.get(claimed.actor_staff_profile_id, claimed.actor_staff_profile_id) if claimed else None
        ),
        family_call_claimed_at=claimed.at if claimed else None,
        family_call_made_at=made.at if made else None,
        emergency_event_id=(
            closed.emergency_event_id
            if closed and closed.emergency_event_id
            else linked.emergency_event_id
            if linked
            else None
        ),
        closed_at=closed.at if closed else None,
        closed_by_name=(s_names.get(closed.actor_staff_profile_id, closed.actor_staff_profile_id) if closed else None),
        found_checkpoint_id=closed.checkpoint_id if closed else None,
        found_checkpoint_name=(
            cp_names.get(closed.checkpoint_id, closed.checkpoint_id) if closed and closed.checkpoint_id else None
        ),
    )


async def build_movements_view(
    auth: Authorized, trip: Trip, resource: Resource, active_staff: str | None
) -> TripMovementsViewOut:
    db = auth.ctx.db
    tv = (trip.id, trip.current_version)
    setting = await db.scalar(select(TripMovementSetting).where(TripMovementSetting.trip_id == trip.id))
    alert_minutes = setting.missing_alert_minutes if setting is not None else DEFAULT_ALERT_MINUTES
    cps = list(
        await db.scalars(
            select(TripJourneyCheckpoint)
            .where(TripJourneyCheckpoint.trip_id == tv[0], TripJourneyCheckpoint.trip_version == tv[1])
            .order_by(TripJourneyCheckpoint.position)
        )
    )
    cp_names = {c.id: c.name for c in cps}
    roster = await journey.participants(auth, trip)
    roster_names: dict[tuple[str, str], str] = {(p.kind, p.ref_id): p.name for p in roster}
    rows = await load_movements(auth, trip)
    cases = list(
        await db.scalars(
            select(TripMissingCase)
            .where(TripMissingCase.trip_id == tv[0], TripMissingCase.trip_version == tv[1])
            .order_by(TripMissingCase.opened_at, TripMissingCase.id)
        )
    )
    case_ids = [c.id for c in cases]
    actions = (
        list(
            await db.scalars(
                select(TripMissingCaseAction)
                .where(TripMissingCaseAction.case_id.in_(case_ids))
                .order_by(TripMissingCaseAction.at, TripMissingCaseAction.id)
            )
        )
        if case_ids
        else []
    )
    actor_ids = (
        {m.recorded_by_staff_profile_id for m in rows}
        | {m.accompanying_staff_profile_id for m in rows if m.accompanying_staff_profile_id}
        | {c.opened_by_staff_profile_id for c in cases}
        | {c.last_confirmed_by_staff_profile_id for c in cases if c.last_confirmed_by_staff_profile_id}
        | {a.actor_staff_profile_id for a in actions}
    )
    s_names = await journey.staff_names(auth, actor_ids)
    actions_by_case: dict[str, list[TripMissingCaseAction]] = {}
    for a in actions:
        actions_by_case.setdefault(a.case_id, []).append(a)
    m85_on = await module_enabled(db, auth.ctx.tenant.tenant_id, "M85")
    can_start_emergency = m85_on and auth.grants.has(m85_service.MANAGE) and active_staff is not None
    active_em_id = (
        await db.scalar(
            select(EmergencyEvent.id)
            .where(
                EmergencyEvent.status == "active",
                or_(EmergencyEvent.campus_id.is_(None), EmergencyEvent.campus_id == trip.campus_id),
            )
            .order_by(EmergencyEvent.started_at.desc(), EmergencyEvent.id)
            .limit(1)
        )
        if m85_on
        else None
    )
    learner_rows = await db.execute(
        select(TripLearner.learner_id, Person.is_minor)
        .join(Learner, Learner.id == TripLearner.learner_id)
        .join(Person, Person.id == Learner.person_id)
        .where(TripLearner.trip_id == trip.id)
        .order_by(TripLearner.position)
    )
    learners = [TripLearnerAgeOut(learner_id=lid, is_minor=is_minor) for lid, is_minor in learner_rows]
    can_manage, _ = await groups_view.can_manage_groups(auth, trip)
    staff_member = await journey.is_trip_staff(auth, trip, active_staff)
    can_record = can_manage or (staff_member and auth.grants.allows(service.RECORD, resource))
    # Names of family collectors go only to a person who may record a handover.
    allowed_map = (
        await collectors.allowed_collectors_for_learners(
            auth, [lr.learner_id for lr in learners], datetime.now(UTC), trip.campus_id
        )
        if can_record
        else {}
    )
    return TripMovementsViewOut(
        trip_id=trip.id,
        trip_version=trip.current_version,
        trip_status=cast(Status, trip.status),
        can_manage=can_manage,
        can_record=can_record,
        is_leader=active_staff is not None and active_staff == trip.leader_staff_profile_id,
        missing_alert_minutes=alert_minutes,
        steps=list(MISSING_STEPS),
        staff_call_list=await _staff_call_list(auth, trip),
        can_start_emergency=can_start_emergency,
        active_emergency_event_id=active_em_id,
        learners=learners,
        allowed_collectors=[
            TripAllowedCollectorOut(
                learner_id=lid,
                collector_kind=cast(Literal["guardian", "authorised_person"], kind),
                collector_ref_id=ref_id,
                label=label,
            )
            for lid, items in allowed_map.items()
            for kind, ref_id, label in items
        ],
        movements=[
            TripMovementOut(
                id=m.id,
                checkpoint_id=m.checkpoint_id,
                checkpoint_name=cp_names.get(m.checkpoint_id, m.checkpoint_id),
                person_kind=cast(PersonKind, m.person_kind),
                person_ref_id=m.person_ref_id,
                person_name=roster_names.get((m.person_kind, m.person_ref_id), m.person_ref_id),
                kind=cast(MovementKind, m.kind),
                collector_kind=cast(HandoverCollectorKind, m.collector_kind) if m.collector_kind else None,
                verification=cast(HandoverVerification, m.verification) if m.verification else None,
                accompanying_staff_profile_id=m.accompanying_staff_profile_id,
                accompanying_staff_name=(
                    s_names.get(m.accompanying_staff_profile_id, m.accompanying_staff_profile_id)
                    if m.accompanying_staff_profile_id
                    else None
                ),
                recorded_at=m.recorded_at,
                recorded_by_staff_profile_id=m.recorded_by_staff_profile_id,
                recorded_by_name=s_names.get(m.recorded_by_staff_profile_id, m.recorded_by_staff_profile_id),
            )
            for m in rows
        ],
        missing_cases=[_case_out(c, actions_by_case.get(c.id, []), cp_names, roster_names, s_names) for c in cases],
    )


async def get_movements_view(auth: Authorized, trip_id: str) -> TripMovementsViewOut:
    trip, resource, active_staff = await journey.scoped_trip(auth, trip_id)
    return await build_movements_view(auth, trip, resource, active_staff)


async def record_movement(writer: Writer, body: TripMovementIn) -> tuple[TripMovementsViewOut, bool]:
    if writer.staff_id is None:
        raise forbidden()
    auth = writer.auth
    db = auth.ctx.db
    await journey.scoped_trip(auth, body.trip_id, require_record=True)
    lock_key = f"m66:move:{auth.ctx.tenant.tenant_id}:{body.client_id}"
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(lock_key, 0))))
    trip, resource, active_staff = await journey.scoped_trip(auth, body.trip_id, lock=True, require_record=True)

    existing = await db.scalar(select(TripMovement).where(TripMovement.client_id == body.client_id))
    if existing is not None:
        await journey.scoped_trip(auth, existing.trip_id, require_record=True)
        if (
            existing.trip_id,
            existing.trip_version,
            existing.checkpoint_id,
            existing.person_kind,
            existing.person_ref_id,
            existing.kind,
            existing.collector_kind,
            existing.collector_ref_id,
            existing.verification,
            existing.accompanying_staff_profile_id,
            existing.recorded_at,
            existing.recorded_by_staff_profile_id,
            existing.device_id,
        ) != (
            trip.id,
            body.trip_version,
            body.checkpoint_id,
            body.person_kind,
            body.person_ref_id,
            body.kind,
            body.collector_kind,
            body.collector_ref_id,
            body.verification,
            body.accompanying_staff_profile_id,
            body.recorded_at,
            writer.staff_id,
            body.device_id,
        ):
            raise conflict()
        return await build_movements_view(auth, trip, resource, active_staff), False

    if (
        body.recorded_at > datetime.now(UTC)
        # Before the trip is confirmed, a learner without consent can only be recorded as not travelling (NEX-837).
        or (
            trip.status not in ("confirmed", "running")
            and not (trip.status == "open_for_consent" and body.kind == "not_travelling")
        )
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

    roster = {(p.kind, p.ref_id) for p in await journey.participants(auth, trip)}
    if (body.person_kind, body.person_ref_id) not in roster:
        raise conflict()
    await movement_checks.require_real_exit(auth, trip, body)

    if body.kind == "handed_over":
        person = await db.scalar(
            select(Person).join(Learner, Learner.person_id == Person.id).where(Learner.id == body.person_ref_id)
        )
        if person is None or person.retention_state != "active":
            raise invalid_field("personRefId")
        if body.collector_kind == "self":
            if person.is_minor:
                raise invalid_field("collectorKind")
        else:
            assert body.collector_kind is not None
            await collectors.verify_collector(
                auth,
                learner_id=body.person_ref_id,
                collector_kind=body.collector_kind,
                collector_ref_id=body.collector_ref_id,
                at=body.recorded_at,
                campus_id=trip.campus_id,
            )
            # A late or back-dated entry must not get round a restriction added since.
            await collectors.verify_collector(
                auth,
                learner_id=body.person_ref_id,
                collector_kind=body.collector_kind,
                collector_ref_id=body.collector_ref_id,
                at=datetime.now(UTC),
                campus_id=trip.campus_id,
                restrictions_only=True,
            )
    elif body.kind == "hospital":
        staff_set = {
            trip.leader_staff_profile_id,
            *await db.scalars(select(TripStaff.staff_profile_id).where(TripStaff.trip_id == trip.id)),
        }
        if body.accompanying_staff_profile_id not in staff_set:
            raise conflict()

    row = TripMovement(
        id=f"trip-movement-{uuid4()}",
        tenant_id=trip.tenant_id,
        recorded_by_staff_profile_id=writer.staff_id,
        **body.model_dump(),
    )
    db.add(row)
    await db.flush()
    await writer.audit(
        "tripMovement", row.id, "tripId", "tripVersion", "checkpointId", "personKind", "kind", "recordedAt"
    )
    return await build_movements_view(auth, trip, resource, active_staff), True
