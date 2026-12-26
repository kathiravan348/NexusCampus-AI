"""M66 consent state per learner for the current plan: one refusal or withdrawal counts as no (D333)."""

from typing import Literal

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import distinct_on

from nexus.core.permissions import Authorized
from nexus.modules.m02.models import Person
from nexus.modules.m13.models import Learner
from nexus.modules.m14.models import current_guardians
from nexus.modules.m66.models import Trip, TripConsent

ConsentState = Literal["given", "refused", "missing"]


async def consent_states(
    auth: Authorized, trip: Trip, learner_ids: set[str], version: int | None = None
) -> dict[str, ConsentState]:
    """Latest decision of each current guardian, or of the adult learner, for one version (default: the current)."""
    states: dict[str, ConsentState] = {lid: "missing" for lid in learner_ids}
    if not learner_ids:
        return states
    db = auth.ctx.db
    people = {
        lid: (person_id, is_minor)
        for lid, person_id, is_minor in await db.execute(
            select(Learner.id, Person.id, Person.is_minor)
            .join(Person, Person.id == Learner.person_id)
            .where(Learner.id.in_(learner_ids), Person.retention_state == "active")
        )
    }
    signers = {
        (learner_person, guardian)
        for learner_person, guardian in await db.execute(
            select(current_guardians.c.learner_person_id, current_guardians.c.guardian_person_id).where(
                current_guardians.c.learner_person_id.in_([pid for pid, is_minor in people.values() if is_minor])
            )
        )
    }
    latest = await db.execute(
        select(TripConsent.learner_id, TripConsent.guardian_person_id, TripConsent.decision)
        .where(
            TripConsent.trip_id == trip.id,
            TripConsent.trip_version == (version or trip.current_version),
            TripConsent.learner_id.in_(people),
        )
        .ext(distinct_on(TripConsent.learner_id, TripConsent.guardian_person_id))
        .order_by(TripConsent.learner_id, TripConsent.guardian_person_id, TripConsent.at.desc(), TripConsent.id.desc())
    )
    for lid, signer, decision in latest:
        person_id, is_minor = people[lid]
        if (person_id, signer) not in signers if is_minor else signer != person_id:
            continue
        if decision != "given":
            states[lid] = "refused"
        elif states[lid] == "missing":
            states[lid] = "given"
    return states
