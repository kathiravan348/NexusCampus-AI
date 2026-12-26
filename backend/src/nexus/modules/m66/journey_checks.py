"""M66 journey exception reads and departure clearance checks."""

from typing import cast

from sqlalchemy import select

from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m61.service import audit
from nexus.modules.m66 import journey
from nexus.modules.m66.journey_models import (
    TripJourneyCheckpoint,
    TripJourneyClearance,
    TripJourneyMark,
)
from nexus.modules.m66.journey_schemas import (
    JourneyExceptionDetailOut,
    JourneyExceptionsOut,
    JourneyPersonRefOut,
    PersonKind,
)
from nexus.modules.m66.models import Trip


async def unseal_reason(cipher: FieldCipher, tenant_id: str, value: str | None) -> str | None:
    if value is None:
        return None
    try:
        return await cipher.decrypt(key_name(tenant_id, "tenant_data"), journey.REASON_FIELD, value)
    except (FieldUnreadable, KeyDestroyed):
        return None


async def get_exceptions(auth: Authorized, trip_id: str, cipher: FieldCipher) -> JourneyExceptionsOut:
    trip, _, _ = await journey.scoped_trip(auth, trip_id)
    rows = list(
        await auth.ctx.db.scalars(
            select(TripJourneyClearance)
            .where(
                TripJourneyClearance.trip_id == trip.id,
                TripJourneyClearance.trip_version == trip.current_version,
                TripJourneyClearance.reason.is_not(None),
            )
            .order_by(TripJourneyClearance.cleared_at, TripJourneyClearance.id)
        )
    )
    names = await journey.staff_names(auth, {r.cleared_by_staff_profile_id for r in rows})
    items = [
        JourneyExceptionDetailOut(
            clearance_id=row.id,
            checkpoint_id=row.checkpoint_id,
            cleared_at=row.cleared_at,
            cleared_by_staff_profile_id=row.cleared_by_staff_profile_id,
            cleared_by_name=names.get(row.cleared_by_staff_profile_id, row.cleared_by_staff_profile_id),
            excepted_people=[
                JourneyPersonRefOut(kind=cast(PersonKind, item["kind"]), ref_id=str(item["refId"]))
                for item in row.excepted_people
            ],
            reason=await unseal_reason(cipher, trip.tenant_id, row.reason),
        )
        for row in rows
    ]
    await audit(auth, "m66.journeyException.read", "trip", trip.id, "reason")
    return JourneyExceptionsOut(trip_id=trip.id, trip_version=trip.current_version, items=items)


async def departure_cleared(auth: Authorized, trip: Trip) -> bool:
    """Fail closed: a version without a planned departure count has not been counted."""
    db = auth.ctx.db
    all_cps = list(
        await db.scalars(
            select(TripJourneyCheckpoint)
            .where(
                TripJourneyCheckpoint.trip_id == trip.id,
                TripJourneyCheckpoint.trip_version == trip.current_version,
            )
            .order_by(TripJourneyCheckpoint.position)
        )
    )
    departures = [cp for cp in all_cps if cp.kind == "departure"]
    if not departures:
        return False
    from nexus.modules.m66 import movements, travel_view

    if not await travel_view.buses_ready_for_departure(auth, trip):
        return False

    roster, cp_ids = await journey.participants(auth, trip), [cp.id for cp in departures]
    trip_movements = await movements.load_movements(auth, trip)
    marks = list(
        await db.scalars(
            select(TripJourneyMark)
            .where(TripJourneyMark.checkpoint_id.in_(cp_ids))
            .order_by(TripJourneyMark.recorded_at, TripJourneyMark.id)
        )
    )
    clearances = list(
        await db.scalars(
            select(TripJourneyClearance)
            .where(TripJourneyClearance.checkpoint_id.in_(cp_ids))
            .order_by(TripJourneyClearance.cleared_at, TripJourneyClearance.id)
        )
    )
    marks_map, clearances_map = journey.latest_marks(marks), journey.latest_clearances(clearances)
    return all(
        journey.is_cleared(
            movements.expected_at_checkpoint(roster, all_cps, trip_movements, cp, marks_map, clearances_map.get(cp.id)),
            cp.id,
            marks_map,
            clearances_map.get(cp.id),
        )
        for cp in departures
    )
