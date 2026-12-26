"""M66 → M17 class-attendance days-away suggestions (NEX-836, ENH-M17-007).

Read-only suggestions: never writes a mark, never replaces a human mark, and reveals zero
destination, health, consent or payment detail to the teacher.
"""

from datetime import UTC, datetime, time, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from sqlalchemy import select

from nexus.core.entitlements import module_enabled
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m01.models import Campus, Institution
from nexus.modules.m15.models import ClassGroup
from nexus.modules.m16.models import TimetableSlot
from nexus.modules.m17.models import AttendanceSession
from nexus.modules.m66 import consents
from nexus.modules.m66.journey_models import TripJourneyCheckpoint, TripJourneyClearance, TripJourneyMark
from nexus.modules.m66.models import Trip, TripLearner, TripRollCall, TripRollCallMark, TripVersion
from nexus.modules.m66.movement_checks import LEAVES
from nexus.modules.m66.movement_models import TripMissingCase, TripMissingCaseAction, TripMovement

CLOSED_MISSING_ACTIONS = frozenset({"closed_found", "closed_emergency"})


class DayAway(Contract):
    learner_id: str
    suggested_status: Literal["excused", "on_leave"]


def _parse_hhmm(value: str) -> time:
    hour, minute = value.split(":")
    return time(int(hour), int(minute))


async def _session_window(auth: Authorized, session: AttendanceSession) -> tuple[datetime, datetime]:
    db = auth.ctx.db
    zone_str: str | None = None
    if session.class_group_id is not None:
        row = (
            await db.execute(
                select(Campus.time_zone, Institution.time_zone)
                .select_from(ClassGroup)
                .join(Institution, Institution.id == ClassGroup.institution_id)
                .outerjoin(Campus, Campus.id == ClassGroup.campus_id)
                .where(ClassGroup.id == session.class_group_id)
            )
        ).first()
        if row is not None:
            zone_str = row[0] or row[1]
    if zone_str is None:
        zone_str = await db.scalar(select(Institution.time_zone).where(Institution.id == session.institution_id))
    tz = ZoneInfo(zone_str or "UTC")

    if session.mode == "period" and session.timetable_slot_id is not None:
        slot = await db.scalar(select(TimetableSlot).where(TimetableSlot.id == session.timetable_slot_id))
        if slot is not None:
            start_local = datetime.combine(session.date, _parse_hhmm(slot.start), tzinfo=tz)
            end_local = datetime.combine(session.date, _parse_hhmm(slot.end), tzinfo=tz)
            if end_local <= start_local:
                end_local = end_local + timedelta(days=1)
            return start_local.astimezone(UTC), end_local.astimezone(UTC)

    day_start = datetime.combine(session.date, time.min, tzinfo=tz)
    day_end = datetime.combine(session.date + timedelta(days=1), time.min, tzinfo=tz)
    return day_start.astimezone(UTC), day_end.astimezone(UTC)


async def _consented_learners(auth: Authorized, trip: Trip, candidates: set[str]) -> set[str]:
    states = await consents.consent_states(auth, trip, candidates)
    return {lid for lid, state in states.items() if state == "given"}


async def _excluded_by_movement_or_missing(auth: Authorized, trip: Trip, candidates: set[str]) -> set[str]:
    if not candidates:
        return set()
    db = auth.ctx.db
    excluded: set[str] = set()
    movs = (
        await db.scalars(
            select(TripMovement)
            .where(
                TripMovement.trip_id == trip.id,
                TripMovement.trip_version == trip.current_version,
                TripMovement.person_kind == "learner",
                TripMovement.person_ref_id.in_(candidates),
            )
            .order_by(TripMovement.recorded_at, TripMovement.id)
        )
    ).all()
    latest_mov: dict[str, str] = {}
    for m in movs:
        latest_mov[m.person_ref_id] = m.kind
    for lid, kind in latest_mov.items():
        if kind in LEAVES:
            excluded.add(lid)

    cases = (
        await db.scalars(
            select(TripMissingCase).where(
                TripMissingCase.trip_id == trip.id,
                TripMissingCase.trip_version == trip.current_version,
                TripMissingCase.person_kind == "learner",
                TripMissingCase.person_ref_id.in_(candidates),
            )
        )
    ).all()
    if cases:
        case_ids = [c.id for c in cases]
        closed_ids = set(
            await db.scalars(
                select(TripMissingCaseAction.case_id).where(
                    TripMissingCaseAction.case_id.in_(case_ids),
                    TripMissingCaseAction.kind.in_(CLOSED_MISSING_ACTIONS),
                )
            )
        )
        for c in cases:
            if c.id not in closed_ids:
                excluded.add(c.person_ref_id)
    return excluded


async def _confirmed_at_last_count(auth: Authorized, trip: Trip, candidates: set[str]) -> set[str]:
    if not candidates:
        return set()
    db = auth.ctx.db
    planned = await db.scalar(
        select(TripJourneyCheckpoint.id)
        .where(
            TripJourneyCheckpoint.trip_id == trip.id,
            TripJourneyCheckpoint.trip_version == trip.current_version,
        )
        .limit(1)
    )
    if planned is not None:
        marks = (
            await db.scalars(
                select(TripJourneyMark)
                .where(
                    TripJourneyMark.trip_id == trip.id,
                    TripJourneyMark.trip_version == trip.current_version,
                    TripJourneyMark.person_kind == "learner",
                    TripJourneyMark.person_ref_id.in_(candidates),
                )
                .order_by(TripJourneyMark.recorded_at, TripJourneyMark.id)
            )
        ).all()
        last_clearance = await db.scalar(
            select(TripJourneyClearance)
            .where(
                TripJourneyClearance.trip_id == trip.id,
                TripJourneyClearance.trip_version == trip.current_version,
            )
            .order_by(TripJourneyClearance.cleared_at.desc(), TripJourneyClearance.id.desc())
            .limit(1)
        )
        # By time, not by place in the plan: overnight checks are stored after the return.
        latest = {m.person_ref_id: m for m in marks}
        at_last_count = {
            m.person_ref_id: m.status
            for m in marks
            if last_clearance is not None and m.checkpoint_id == last_clearance.checkpoint_id
        }
        return {
            lid
            for lid, m in latest.items()
            if m.status == "present"
            and (
                last_clearance is None
                or at_last_count.get(lid) == "present"
                or m.recorded_at >= last_clearance.cleared_at
            )
        }

    # Fallback for Stage 6 trips that have no NEX-831 checkpoints, using the latest M66 roll call.
    last_call = await db.scalar(
        select(TripRollCall)
        .where(TripRollCall.trip_id == trip.id)
        .order_by(TripRollCall.taken_at.desc(), TripRollCall.id.desc())
        .limit(1)
    )
    if last_call is None:
        return set()
    present = set(
        await db.scalars(
            select(TripRollCallMark.learner_id).where(
                TripRollCallMark.roll_call_id == last_call.id,
                TripRollCallMark.learner_id.in_(candidates),
                TripRollCallMark.status == "present",
            )
        )
    )
    return present


async def suggestions(
    auth: Authorized, session: AttendanceSession, roster: set[str], on_leave: set[str], page: PageQuery
) -> Page[DayAway]:
    """Away on a school trip, or on approved leave (`on_leave`, NEX-884); the trip counts first."""
    db = auth.ctx.db
    ids: set[str] = set()
    if roster and await module_enabled(db, auth.ctx.tenant.tenant_id, "M66"):
        session_start, session_end = await _session_window(auth, session)
        rows = (
            await db.execute(
                select(Trip, TripVersion)
                .join(
                    TripVersion,
                    (TripVersion.trip_id == Trip.id) & (TripVersion.version == Trip.current_version),
                )
                .where(
                    Trip.status.in_(("running", "completed")),
                    TripVersion.departs_at < session_end,
                    TripVersion.returns_at > session_start,
                )
            )
        ).all()
        for trip, _ver in rows:
            trip_learners = set(
                await db.scalars(
                    select(TripLearner.learner_id).where(
                        TripLearner.trip_id == trip.id,
                        TripLearner.learner_id.in_(roster),
                    )
                )
            )
            if not trip_learners:
                continue
            consented = await _consented_learners(auth, trip, trip_learners)
            if not consented:
                continue
            excluded = await _excluded_by_movement_or_missing(auth, trip, consented)
            eligible = consented - excluded
            if not eligible:
                continue
            confirmed = await _confirmed_at_last_count(auth, trip, eligible)
            ids.update(confirmed)

    items = [
        DayAway(learner_id=lid, suggested_status="excused" if lid in ids else "on_leave")
        for lid in sorted(ids | on_leave)
    ]
    return Page.of(items[page.offset : page.offset + page.page_size], len(items), page)
