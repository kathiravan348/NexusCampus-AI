"""M66 rules that stop a counted learner from leaving the expected list without a real exit (NEX-834)."""

from sqlalchemy import func, select

from nexus.core.permissions import Authorized
from nexus.modules.m47.service import conflict
from nexus.modules.m66.journey_models import TripJourneyCheckpoint, TripJourneyClearance, TripJourneyMark
from nexus.modules.m66.models import Trip
from nexus.modules.m66.movement_models import TripMovement
from nexus.modules.m66.movement_schemas import TripMovementIn

# A person whose latest movement is one of these is not with the trip.
LEAVES = frozenset({"not_travelling", "handed_over", "hospital"})


async def _left_school_with_trip(auth: Authorized, trip: Trip, body: TripMovementIn) -> bool:
    """The departure count is cleared and this learner was marked present at it or at any later count."""
    db = auth.ctx.db
    departure = (
        await db.execute(
            select(TripJourneyCheckpoint.position)
            .join(TripJourneyClearance, TripJourneyClearance.checkpoint_id == TripJourneyCheckpoint.id)
            .where(
                TripJourneyCheckpoint.trip_id == trip.id,
                TripJourneyCheckpoint.trip_version == trip.current_version,
                TripJourneyCheckpoint.kind == "departure",
            )
            .order_by(TripJourneyCheckpoint.position)
            .limit(1)
        )
    ).scalar_one_or_none()
    if departure is None:
        return False
    counted = await db.scalar(
        select(func.count())
        .select_from(TripJourneyMark)
        .join(TripJourneyCheckpoint, TripJourneyCheckpoint.id == TripJourneyMark.checkpoint_id)
        .where(
            TripJourneyMark.trip_id == trip.id,
            TripJourneyMark.trip_version == trip.current_version,
            TripJourneyMark.person_kind == "learner",
            TripJourneyMark.person_ref_id == body.person_ref_id,
            TripJourneyMark.status == "present",
            TripJourneyCheckpoint.position >= departure,
        )
    )
    return bool(counted)


async def require_real_exit(auth: Authorized, trip: Trip, body: TripMovementIn) -> None:
    """A learner who left school with the trip leaves it only by handover or hospital, and only once."""
    if body.person_kind != "learner":
        return
    if body.kind == "not_travelling" and await _left_school_with_trip(auth, trip, body):
        raise conflict()
    if body.kind == "handed_over":
        latest = await auth.ctx.db.scalar(
            select(TripMovement.kind)
            .where(
                TripMovement.trip_id == trip.id,
                TripMovement.trip_version == trip.current_version,
                TripMovement.person_kind == "learner",
                TripMovement.person_ref_id == body.person_ref_id,
                TripMovement.recorded_at <= body.recorded_at,
            )
            .order_by(TripMovement.recorded_at.desc(), TripMovement.id.desc())
            .limit(1)
        )
        if latest in ("handed_over", "not_travelling"):
            raise conflict()
