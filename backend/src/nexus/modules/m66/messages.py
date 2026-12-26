"""M66 family messages for a completed count: left school, reached the place, back at school (NEX-837, D333 (6))."""

from datetime import UTC, datetime
from typing import Literal

import sqlalchemy as sa
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.events import emit_event
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m02.models import Person
from nexus.modules.m13.models import Learner
from nexus.modules.m52.family import ensure_push_templates
from nexus.modules.m56.writes import Writer
from nexus.modules.m66 import journey, movements, service
from nexus.modules.m66.journey_models import TripJourneyCheckpoint, TripJourneyClearance, TripJourneyMark
from nexus.modules.m66.models import Trip
from nexus.modules.m66.movement_checks import LEAVES
from nexus.modules.m66.movement_models import TripMessage, TripMissingCase, TripMissingCaseAction
from nexus.modules.m66.travel_models import TripBusStop

MessageKind = Literal["left", "arrived", "returned"]
EVENT = "m66.tripMessage."
_TEXTS: dict[MessageKind, dict[str, str]] = {
    "left": {
        "en": "A school trip has left. Open Trips for details.",
        "hi": "स्कूल की यात्रा रवाना हो गई है। जानकारी के लिए यात्राएं देखें।",
        "ta": "பள்ளிப் பயணம் புறப்பட்டது. விவரங்களுக்குப் பயணங்கள் பகுதியைப் பார்க்கவும்.",
    },
    "arrived": {
        "en": "A school trip has arrived. Open Trips for details.",
        "hi": "स्कूल की यात्रा पहुंच गई है। जानकारी के लिए यात्राएं देखें।",
        "ta": "பள்ளிப் பயணம் சென்றடைந்தது. விவரங்களுக்குப் பயணங்கள் பகுதியைப் பார்க்கவும்.",
    },
    "returned": {
        "en": "A school trip is back at school. Open Trips for details.",
        "hi": "स्कूल की यात्रा वापस स्कूल आ गई है। जानकारी के लिए यात्राएं देखें।",
        "ta": "பள்ளிப் பயணம் பள்ளிக்குத் திரும்பியது. விவரங்களுக்குப் பயணங்கள் பகுதியைப் பார்க்கவும்.",
    },
}

# Explicit responsibility on the learner's local day, now and when the learner was counted; minors only.
_LINKS = """
FROM trip_messages m
JOIN learners l ON l.id=m.learner_id AND l.tenant_id=m.tenant_id
JOIN institutions i ON i.id=l.institution_id AND i.tenant_id=l.tenant_id
JOIN people p ON p.id=l.person_id AND p.tenant_id=l.tenant_id
JOIN guardian_relationships g ON g.learner_person_id=l.person_id AND g.tenant_id=l.tenant_id
WHERE p.is_minor AND p.retention_state='active'
AND g.parental_responsibility AND g.pickup_right <> 'court_restricted'
AND (now() AT TIME ZONE i.time_zone)::date BETWEEN g.effective_from AND coalesce(g.effective_to,'infinity'::date)
AND (m.counted_at AT TIME ZONE i.time_zone)::date >= g.effective_from
"""


class TripMessageOut(Contract):
    id: str
    learner_id: str
    name: str
    kind: MessageKind
    counted_at: datetime


class TripMessagesOut(Contract):
    trip_id: str
    items: list[TripMessageOut]


async def recipients(db: AsyncSession, message_id: str) -> list[str]:
    query = sa.text("SELECT DISTINCT g.guardian_person_id " + _LINKS + " AND m.id=:id ORDER BY 1")
    return list(await db.scalars(query, {"id": message_id}))


async def get_messages(auth: Authorized, trip_id: str) -> TripMessagesOut:
    """The caller's own children only; staff read the counts themselves."""
    trip = await service.scoped_trip(auth, trip_id)
    query = (
        "SELECT DISTINCT m.id, m.learner_id, coalesce(nullif(p.preferred_name,''),p.legal_name) AS name, "
        "m.kind, m.counted_at " + _LINKS + " AND m.trip_id=:trip AND g.guardian_person_id=:person "
        "ORDER BY m.counted_at, m.id"
    )
    rows = await auth.ctx.db.execute(sa.text(query), {"trip": trip.id, "person": auth.ctx.person_id})
    return TripMessagesOut(trip_id=trip.id, items=[TripMessageOut.model_validate(row) for row in rows.mappings()])


async def _kind(db: AsyncSession, cp: TripJourneyCheckpoint) -> MessageKind | None:
    if cp.kind == "departure":
        return "left"
    if cp.kind == "return":
        return "returned"
    if cp.kind not in ("activity", "stop"):
        return None
    # The place is the first activity; without one, the first stop that is not a rest, meal or driver stop of a bus.
    points = list(
        await db.scalars(
            select(TripJourneyCheckpoint)
            .where(
                TripJourneyCheckpoint.trip_id == cp.trip_id,
                TripJourneyCheckpoint.trip_version == cp.trip_version,
                TripJourneyCheckpoint.kind.in_(("activity", "stop")),
                TripJourneyCheckpoint.id.not_in(
                    select(TripBusStop.checkpoint_id).where(TripBusStop.checkpoint_id.is_not(None))
                ),
            )
            .order_by(TripJourneyCheckpoint.position)
        )
    )
    first = next((p for p in points if p.kind == "activity"), points[0] if points else None)
    return "arrived" if first is not None and first.id == cp.id else None


async def _counted_minors(auth: Authorized, trip: Trip, cp: TripJourneyCheckpoint) -> dict[str, datetime]:
    """Learners marked present in this count once a person completed it, without anyone who needs a call instead."""
    db = auth.ctx.db
    clearance = await db.scalar(
        select(TripJourneyClearance)
        .where(TripJourneyClearance.checkpoint_id == cp.id)
        .order_by(TripJourneyClearance.cleared_at.desc(), TripJourneyClearance.id.desc())
        .limit(1)
    )
    if clearance is None:
        return {}
    marks = journey.latest_marks(
        list(
            await db.scalars(
                select(TripJourneyMark)
                .where(TripJourneyMark.checkpoint_id == cp.id)
                .order_by(TripJourneyMark.recorded_at, TripJourneyMark.id)
            )
        )
    )
    points = list(
        await db.scalars(
            select(TripJourneyCheckpoint)
            .where(TripJourneyCheckpoint.trip_id == trip.id, TripJourneyCheckpoint.trip_version == trip.current_version)
            .order_by(TripJourneyCheckpoint.position)
        )
    )
    moves = await movements.load_movements(auth, trip)
    roster = await journey.participants(auth, trip)
    expected = movements.expected_at_checkpoint(roster, points, moves, cp, marks, clearance)
    if not journey.is_cleared(expected, cp.id, marks, clearance):
        return {}
    last_move = {m.person_ref_id: m.kind for m in moves if m.person_kind == "learner"}
    closed = select(TripMissingCaseAction.case_id).where(
        TripMissingCaseAction.kind.in_(("closed_found", "closed_emergency"))
    )
    missing = set(
        await db.scalars(
            select(TripMissingCase.person_ref_id).where(
                TripMissingCase.trip_id == trip.id,
                TripMissingCase.trip_version == trip.current_version,
                TripMissingCase.person_kind == "learner",
                TripMissingCase.id.not_in(closed),
            )
        )
    )
    counted = {
        ref_id: mark.recorded_at
        for (_, person_kind, ref_id), mark in marks.items()
        if person_kind == "learner"
        and mark.status == "present"
        and ref_id not in missing
        and last_move.get(ref_id) not in LEAVES
    }
    minors = set(
        await db.scalars(
            select(Learner.id)
            .join(Person, Person.id == Learner.person_id)
            .where(Learner.id.in_(counted), Person.is_minor, Person.retention_state == "active")
        )
    )
    return {learner: at for learner, at in counted.items() if learner in minors}


async def notify(writer: Writer, trip: Trip, cp: TripJourneyCheckpoint) -> None:
    """Called after a mark or a clearance; the unique row makes a repeated or late count send once."""
    ctx = writer.auth.ctx
    kind = await _kind(ctx.db, cp)
    counted = await _counted_minors(writer.auth, trip, cp) if kind else {}
    if kind is None or not counted:
        return
    event = EVENT + kind
    school = (await journey.place(writer.auth, trip)).institution_id
    for learner, counted_at in sorted(counted.items()):
        message_id = await ctx.db.scalar(
            insert(TripMessage)
            .values(
                id=new_id("tmg"),
                tenant_id=trip.tenant_id,
                trip_id=trip.id,
                trip_version=trip.current_version,
                checkpoint_id=cp.id,
                learner_id=learner,
                kind=kind,
                counted_at=counted_at,
                created_at=datetime.now(UTC),
            )
            .on_conflict_do_nothing(constraint="uq_trip_messages_point_learner")
            .returning(TripMessage.id)
        )
        persons = await recipients(ctx.db, message_id) if message_id else []
        if message_id is None or not persons:
            continue
        await ensure_push_templates(writer, event, _TEXTS[kind])
        await emit_event(
            ctx.db,
            ctx.tenant,
            event_type=event,
            event_id=message_id,
            actor_id=ctx.user_id,
            correlation_id=message_id,
            payload={"recipientPersonIds": persons, "channels": ["push"], "institutionId": school},
        )
