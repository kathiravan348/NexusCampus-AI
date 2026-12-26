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
from nexus.modules.m02.models import Person
from nexus.modules.m13.models import Learner
from nexus.modules.m14.models import current_guardians
from nexus.modules.m15.models import ClassGroup
from nexus.modules.m16.models import TimetableSlot
from nexus.modules.m17.models import AttendanceSession
from nexus.modules.m66.journey_models import TripJourneyCheckpoint, TripJourneyMark
from nexus.modules.m66.models import Trip, TripConsent, TripLearner, TripRollCall, TripRollCallMark, TripVersion
from nexus.modules.m66.movement_models import TripMissingCase, TripMissingCaseAction, TripMovement

EXCLUDED_MOVEMENTS = frozenset({"not_travelling", "handed_over", "hospital"})
CLOSED_MISSING_ACTIONS = frozenset({"closed_found", "closed_emergency"})


class DayAway(Contract):
    learner_id: str
    suggested_status: Literal["excused"]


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
    if not candidates:
        return set()
    db = auth.ctx.db
    learner_people = (
        await db.execute(
            select(Learner.id, Person.id, Person.is_minor)
            .join(Person, Person.id == Learner.person_id)
            .where(Learner.id.in_(candidates), Person.retention_state == "active")
        )
    ).all()
    if not learner_people:
        return set()
    person_by_learner = {lid: (pid, is_minor) for lid, pid, is_minor in learner_people}
    minor_person_ids = [pid for _, pid, is_minor in learner_people if is_minor]
    guardians_by_learner_person: dict[str, set[str]] = {}
    if minor_person_ids:
        g_rows = (
            await db.execute(
                select(current_guardians.c.learner_person_id, current_guardians.c.guardian_person_id).where(
                    current_guardians.c.learner_person_id.in_(minor_person_ids)
                )
            )
        ).all()
        for lp, gp in g_rows:
            guardians_by_learner_person.setdefault(lp, set()).add(gp)

    consents = (
        await db.scalars(
            select(TripConsent)
            .where(
                TripConsent.trip_id == trip.id,
                TripConsent.trip_version == trip.current_version,
                TripConsent.learner_id.in_(person_by_learner),
            )
            .order_by(TripConsent.at, TripConsent.id)
        )
    ).all()
    latest: dict[str, str] = {}
    for row in consents:
        pid, is_minor = person_by_learner[row.learner_id]
        if is_minor:
            if row.guardian_person_id not in guardians_by_learner_person.get(pid, set()):
                continue
        elif row.guardian_person_id != pid:
            continue
        latest[row.learner_id] = row.decision
    return {lid for lid, dec in latest.items() if dec == "given"}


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
        if kind in EXCLUDED_MOVEMENTS:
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
    checkpoints = (
        await db.scalars(
            select(TripJourneyCheckpoint)
            .where(
                TripJourneyCheckpoint.trip_id == trip.id,
                TripJourneyCheckpoint.trip_version == trip.current_version,
            )
            .order_by(TripJourneyCheckpoint.position, TripJourneyCheckpoint.id)
        )
    ).all()
    if checkpoints:
        cp_pos = {cp.id: i for i, cp in enumerate(checkpoints)}
        marks = (
            await db.scalars(
                select(TripJourneyMark)
                .where(
                    TripJourneyMark.trip_id == trip.id,
                    TripJourneyMark.trip_version == trip.current_version,
                    TripJourneyMark.person_kind == "learner",
                    TripJourneyMark.checkpoint_id.in_(cp_pos),
                )
                .order_by(TripJourneyMark.recorded_at, TripJourneyMark.id)
            )
        ).all()
        if not marks:
            return set()
        # Latest mark per learner ordered by checkpoint position, then recorded_at, id.
        latest_by_learner: dict[str, tuple[int, datetime, str, str]] = {}
        for m in marks:
            if m.person_ref_id not in candidates:
                continue
            key = (cp_pos[m.checkpoint_id], m.recorded_at, m.id)
            prev = latest_by_learner.get(m.person_ref_id)
            if prev is None or key > prev[:3]:
                latest_by_learner[m.person_ref_id] = (*key, m.status)
        return {lid for lid, entry in latest_by_learner.items() if entry[3] == "present"}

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
    auth: Authorized, session: AttendanceSession, roster: set[str], page: PageQuery
) -> Page[DayAway]:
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

    items = [DayAway(learner_id=lid, suggested_status="excused") for lid in sorted(ids)]
    return Page.of(items[page.offset : page.offset + page.page_size], len(items), page)
