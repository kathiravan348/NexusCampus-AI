"""M66 trip occasions: prefill from M64 events, M65 matches, and M21 exams, plus source diff/sync (NEX-836)."""

from dataclasses import dataclass
from datetime import UTC, datetime, time, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from sqlalchemy import delete, select

from nexus.core.entitlements import module_enabled
from nexus.core.errors import ApiError
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m01.models import Campus, Institution
from nexus.modules.m01.places import allowed_at, in_places
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m15.places import learners_at
from nexus.modules.m21 import service as m21_service
from nexus.modules.m21.models import Exam, ExamPaper, HallTicket
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m56.writes import Writer
from nexus.modules.m64 import service as m64_service
from nexus.modules.m64.models import CampusEvent, EventRegistration
from nexus.modules.m65 import service as m65_service
from nexus.modules.m65.models import SportFixture, SportTeam, SportTeamSquad
from nexus.modules.m66 import service
from nexus.modules.m66.models import TripLearner
from nexus.modules.m66.schemas import LinkedOccasionKind


class OccasionLearnerOut(Contract):
    learner_id: str
    name: str


class TripOccasionPrefillOut(Contract):
    occasion_kind: LinkedOccasionKind
    source_ref_id: str
    source_title: str
    source_status: str
    source_cancelled: bool
    campus_id: str | None
    suggested_title: str
    suggested_destination: str
    suggested_departs_at: datetime
    suggested_returns_at: datetime
    learner_ids: list[str]
    learners: list[OccasionLearnerOut]


class TripOccasionSyncOut(Contract):
    trip_id: str
    occasion_kind: Literal["trip", "event", "match", "exam", "camp", "industrial_visit"]
    source_ref_id: str | None
    source_available: bool
    source_title: str | None
    source_status: str | None
    source_cancelled: bool
    added_learners: list[OccasionLearnerOut]
    removed_learners: list[OccasionLearnerOut]
    can_apply: bool


@dataclass(frozen=True)
class _ResolvedSource:
    occasion_kind: LinkedOccasionKind
    source_ref_id: str
    source_title: str
    source_status: str
    source_cancelled: bool
    campus_id: str | None
    suggested_title: str
    suggested_destination: str
    suggested_departs_at: datetime
    suggested_returns_at: datetime
    learner_ids: list[str]
    # Learners of the source that this person may not see; they are never named or counted out loud.
    hidden_learner_ids: frozenset[str] = frozenset()


def _source_module(kind: LinkedOccasionKind) -> tuple[str, str]:
    if kind == "event":
        return "M64", m64_service.READ
    if kind == "match":
        return "M65", m65_service.READ
    return "M21", m21_service.READ


async def _learner_names(auth: Authorized, ids: list[str]) -> list[OccasionLearnerOut]:
    if not ids:
        return []
    rows = (
        await auth.ctx.db.execute(
            select(Learner.id, Person.preferred_name, Person.legal_name)
            .join(Person, Person.id == Learner.person_id)
            .where(Learner.id.in_(ids))
        )
    ).all()
    by_id = {lid: (pref or legal) for lid, pref, legal in rows}
    return [OccasionLearnerOut(learner_id=lid, name=by_id.get(lid, lid)) for lid in ids if lid in by_id]


async def _split_visible(auth: Authorized, right: str, ids: list[str]) -> tuple[list[str], frozenset[str]]:
    if not ids:
        return [], frozenset()
    visible = set(
        await auth.ctx.db.scalars(
            select(Learner.id).where(Learner.id.in_(ids), Learner.id.in_(learners_at(auth, right)))
        )
    )
    return [lid for lid in ids if lid in visible], frozenset(lid for lid in ids if lid not in visible)


async def _first_campus(auth: Authorized, institution_id: str | None = None) -> str | None:
    stmt = select(Campus.id).where(in_places(auth, service.MANAGE, Campus.institution_id, Campus.id))
    if institution_id is not None:
        stmt = stmt.where(Campus.institution_id == institution_id)
    campus_id = await auth.ctx.db.scalar(stmt.order_by(Campus.id).limit(1))
    if campus_id is not None:
        return campus_id
    fallback = select(Campus.id)
    if institution_id is not None:
        fallback = fallback.where(Campus.institution_id == institution_id)
    return await auth.ctx.db.scalar(fallback.order_by(Campus.id).limit(1))


async def _resolve_event(auth: Authorized, source_id: str) -> _ResolvedSource:
    db = auth.ctx.db
    event = await db.scalar(select(CampusEvent).where(CampusEvent.id == source_id))
    if event is None:
        raise not_found()
    if event.status == "draft" and not auth.grants.has(m64_service.MANAGE):
        raise not_found()
    if event.campus_id is not None:
        campus = await db.scalar(select(Campus).where(Campus.id == event.campus_id))
        if campus is None or not await allowed_at(auth, m64_service.READ, campus.institution_id, campus.id):
            raise forbidden()
    regs = (
        await db.scalars(
            select(EventRegistration.attendee_ref_id)
            .where(
                EventRegistration.event_id == event.id,
                EventRegistration.attendee_kind == "learner",
                EventRegistration.attendee_ref_id.is_not(None),
                EventRegistration.status.in_(("registered", "attended")),
            )
            .order_by(EventRegistration.created_at, EventRegistration.id)
        )
    ).all()
    ref_ids = [r for r in regs if r is not None]
    learner_ids: list[str] = []
    if ref_ids:
        # M64 stores RoleProfile.id (kind='learner') in attendee_ref_id; also tolerate direct Learner.id.
        profile_rows = (
            await db.execute(
                select(RoleProfile.id, Learner.id)
                .join(Learner, Learner.person_id == RoleProfile.person_id)
                .where(RoleProfile.id.in_(ref_ids), RoleProfile.kind == "learner")
            )
        ).all()
        profile_to_learner = {pid: lid for pid, lid in profile_rows}
        direct_learners = set(await db.scalars(select(Learner.id).where(Learner.id.in_(ref_ids))))
        seen: set[str] = set()
        for ref in ref_ids:
            lid = profile_to_learner.get(ref) or (ref if ref in direct_learners else None)
            if lid and lid not in seen:
                seen.add(lid)
                learner_ids.append(lid)
    learner_ids, hidden = await _split_visible(auth, m64_service.READ, learner_ids)
    campus_id = event.campus_id or await _first_campus(auth)
    return _ResolvedSource(
        occasion_kind="event",
        source_ref_id=event.id,
        source_title=event.title,
        source_status=event.status,
        source_cancelled=event.status == "cancelled",
        campus_id=campus_id,
        suggested_title=event.title[:200],
        suggested_destination=event.venue[:200],
        suggested_departs_at=event.starts_at,
        suggested_returns_at=event.ends_at,
        learner_ids=learner_ids,
        hidden_learner_ids=hidden,
    )


async def _resolve_match(auth: Authorized, source_id: str) -> _ResolvedSource:
    db = auth.ctx.db
    fixture = await db.scalar(select(SportFixture).where(SportFixture.id == source_id))
    if fixture is None:
        raise not_found()
    if fixture.home_away not in ("away", "neutral"):
        raise conflict()
    team = await db.scalar(select(SportTeam).where(SportTeam.id == fixture.team_id))
    if team is None:
        raise not_found()
    squad_rows = (
        await db.scalars(
            select(SportTeamSquad.learner_id)
            .where(SportTeamSquad.team_id == team.id)
            .order_by(SportTeamSquad.position, SportTeamSquad.learner_id)
        )
    ).all()
    learner_ids, hidden = await _split_visible(auth, m65_service.READ, list(squad_rows))
    if squad_rows:
        if not learner_ids:
            raise forbidden()
        first_campus = await db.scalar(select(Learner.campus_id).where(Learner.id == learner_ids[0]))
    else:
        first_campus = None
    campus_id = first_campus or await _first_campus(auth)
    title = f"{team.name} vs {fixture.opponent_name}"[:200]
    return _ResolvedSource(
        occasion_kind="match",
        source_ref_id=fixture.id,
        source_title=title,
        source_status=fixture.status,
        source_cancelled=fixture.status == "cancelled",
        campus_id=campus_id,
        suggested_title=title,
        suggested_destination=fixture.venue[:200],
        suggested_departs_at=fixture.starts_at,
        suggested_returns_at=fixture.starts_at + timedelta(hours=3),
        learner_ids=learner_ids,
        hidden_learner_ids=hidden,
    )


def _hhmm(value: str, fallback: time) -> time:
    try:
        hour, minute = value.split(":")
        return time(int(hour), int(minute))
    except ValueError:
        return fallback


async def _resolve_exam(auth: Authorized, source_id: str) -> _ResolvedSource:
    db = auth.ctx.db
    exam = await db.scalar(select(Exam).where(Exam.id == source_id))
    if exam is None:
        raise not_found()
    if not await allowed_at(auth, m21_service.READ, exam.institution_id, None):
        has_campus = await db.scalar(
            select(Campus.id)
            .where(
                Campus.institution_id == exam.institution_id,
                in_places(auth, m21_service.READ, Campus.institution_id, Campus.id),
            )
            .limit(1)
        )
        if has_campus is None:
            raise forbidden()
    ticket_learners = (
        await db.scalars(
            select(HallTicket.learner_id)
            .where(
                HallTicket.exam_id == exam.id,
                HallTicket.revoked.is_(False),
            )
            .order_by(HallTicket.list_order, HallTicket.id)
        )
    ).all()
    learner_ids, hidden = await _split_visible(auth, m21_service.READ, list(dict.fromkeys(ticket_learners)))
    zone_str = await db.scalar(select(Institution.time_zone).where(Institution.id == exam.institution_id))
    tz = ZoneInfo(zone_str or "UTC")
    papers = (
        await db.scalars(
            select(ExamPaper).where(ExamPaper.exam_id == exam.id).order_by(ExamPaper.date, ExamPaper.start)
        )
    ).all()
    if papers:
        first_p, last_p = papers[0], papers[-1]
        start_local = datetime.combine(first_p.date, _hhmm(first_p.start, time(8, 0)), tzinfo=tz)
        end_local = datetime.combine(last_p.date, _hhmm(last_p.end, time(17, 0)), tzinfo=tz)
        if end_local <= start_local:
            end_local = start_local + timedelta(hours=3)
    else:
        start_local = datetime.combine(exam.starts_on, time(8, 0), tzinfo=tz)
        end_local = datetime.combine(exam.ends_on, time(17, 0), tzinfo=tz)
        if end_local <= start_local:
            end_local = start_local + timedelta(hours=9)
    first_campus = (
        await db.scalar(select(Learner.campus_id).where(Learner.id == learner_ids[0])) if learner_ids else None
    )
    campus_id = first_campus or await _first_campus(auth, exam.institution_id)
    return _ResolvedSource(
        occasion_kind="exam",
        source_ref_id=exam.id,
        source_title=exam.name,
        source_status=exam.status,
        source_cancelled=False,
        campus_id=campus_id,
        suggested_title=exam.name[:200],
        suggested_destination=exam.name[:200],
        suggested_departs_at=start_local.astimezone(UTC),
        suggested_returns_at=end_local.astimezone(UTC),
        learner_ids=learner_ids,
        hidden_learner_ids=hidden,
    )


async def resolve_source(auth: Authorized, kind: LinkedOccasionKind, source_id: str) -> _ResolvedSource:
    if "\x00" in source_id or not source_id.strip():
        raise not_found()
    mod_id, perm = _source_module(kind)
    if not await module_enabled(auth.ctx.db, auth.ctx.tenant.tenant_id, mod_id):
        raise forbidden()
    if not auth.grants.has(perm):
        raise forbidden()
    if kind == "event":
        return await _resolve_event(auth, source_id)
    if kind == "match":
        return await _resolve_match(auth, source_id)
    return await _resolve_exam(auth, source_id)


async def prefill_occasion(auth: Authorized, kind: LinkedOccasionKind, source_id: str) -> TripOccasionPrefillOut:
    resolved = await resolve_source(auth, kind, source_id)
    learners = await _learner_names(auth, resolved.learner_ids)
    return TripOccasionPrefillOut(
        occasion_kind=resolved.occasion_kind,
        source_ref_id=resolved.source_ref_id,
        source_title=resolved.source_title,
        source_status=resolved.source_status,
        source_cancelled=resolved.source_cancelled,
        campus_id=resolved.campus_id,
        suggested_title=resolved.suggested_title,
        suggested_destination=resolved.suggested_destination,
        suggested_departs_at=resolved.suggested_departs_at,
        suggested_returns_at=resolved.suggested_returns_at,
        learner_ids=[row.learner_id for row in learners],
        learners=learners,
    )


async def validate_source_link(auth: Authorized, kind: str, source_id: str | None) -> None:
    if kind not in ("event", "match", "exam"):
        return
    if source_id is None:
        raise conflict()
    await resolve_source(auth, kind, source_id)  # type: ignore[arg-type]


async def get_occasion_sync(auth: Authorized, trip_id: str) -> TripOccasionSyncOut:
    trip = await service.scoped_trip(auth, trip_id)
    if not await service.full_scope(auth, trip.id):
        raise not_found()
    can_manage = await service.manages(auth, trip.id)
    if trip.occasion_kind not in ("event", "match", "exam") or trip.source_ref_id is None:
        return TripOccasionSyncOut(
            trip_id=trip.id,
            occasion_kind=trip.occasion_kind,  # type: ignore[arg-type]
            source_ref_id=None,
            source_available=False,
            source_title=None,
            source_status=None,
            source_cancelled=False,
            added_learners=[],
            removed_learners=[],
            can_apply=False,
        )
    mod_id, perm = _source_module(trip.occasion_kind)  # type: ignore[arg-type]
    if not await module_enabled(auth.ctx.db, auth.ctx.tenant.tenant_id, mod_id) or not auth.grants.has(perm):
        return TripOccasionSyncOut(
            trip_id=trip.id,
            occasion_kind=trip.occasion_kind,  # type: ignore[arg-type]
            source_ref_id=trip.source_ref_id,
            source_available=False,
            source_title=None,
            source_status=None,
            source_cancelled=False,
            added_learners=[],
            removed_learners=[],
            can_apply=False,
        )
    try:
        resolved = await resolve_source(auth, trip.occasion_kind, trip.source_ref_id)  # type: ignore[arg-type]
    except ApiError:
        return TripOccasionSyncOut(
            trip_id=trip.id,
            occasion_kind=trip.occasion_kind,  # type: ignore[arg-type]
            source_ref_id=trip.source_ref_id,
            source_available=False,
            source_title=None,
            source_status=None,
            source_cancelled=False,
            added_learners=[],
            removed_learners=[],
            can_apply=False,
        )
    current_ids = list(
        await auth.ctx.db.scalars(
            select(TripLearner.learner_id).where(TripLearner.trip_id == trip.id).order_by(TripLearner.position)
        )
    )
    current_set = set(current_ids)
    source_set = set(resolved.learner_ids) | resolved.hidden_learner_ids
    added_ids = [lid for lid in resolved.learner_ids if lid not in current_set]
    removed_ids = [lid for lid in current_ids if lid not in source_set]
    can_apply = (
        can_manage
        and trip.status in ("planning", "open_for_consent")
        and len(resolved.learner_ids) >= 1
        and not resolved.hidden_learner_ids
        and (len(added_ids) > 0 or len(removed_ids) > 0)
    )
    return TripOccasionSyncOut(
        trip_id=trip.id,
        occasion_kind=trip.occasion_kind,  # type: ignore[arg-type]
        source_ref_id=trip.source_ref_id,
        source_available=True,
        source_title=resolved.source_title,
        source_status=resolved.source_status,
        source_cancelled=resolved.source_cancelled,
        added_learners=await _learner_names(auth, added_ids),
        removed_learners=await _learner_names(auth, removed_ids),
        can_apply=can_apply,
    )


async def apply_occasion_sync(writer: Writer, trip_id: str) -> TripOccasionSyncOut:
    auth = writer.auth
    trip = await service.scoped_trip(auth, trip_id, lock=True)
    if not await service.manages(auth, trip.id):
        raise not_found()
    if trip.status not in ("planning", "open_for_consent"):
        raise conflict()
    if trip.occasion_kind not in ("event", "match", "exam") or trip.source_ref_id is None:
        raise conflict()
    resolved = await resolve_source(auth, trip.occasion_kind, trip.source_ref_id)  # type: ignore[arg-type]
    # Applying a list that this person sees only in part would drop learners without saying so.
    if not resolved.learner_ids or resolved.hidden_learner_ids:
        raise conflict()
    db = auth.ctx.db
    await db.execute(delete(TripLearner).where(TripLearner.trip_id == trip.id))
    db.add_all(
        [
            TripLearner(tenant_id=trip.tenant_id, trip_id=trip.id, position=i, learner_id=lid)
            for i, lid in enumerate(resolved.learner_ids)
        ]
    )
    trip.updated_at = datetime.now(UTC)
    await writer.audit("trip", trip.id, "learnerIds")
    return await get_occasion_sync(auth, trip.id)
