"""Prepare a single learner's dated paper from live permissions, without court notes."""

from sqlalchemy import select

from nexus.core.permissions import Authorized
from nexus.modules.m02.models import Person
from nexus.modules.m02.service import audit, not_found
from nexus.modules.m14.models import AuthorisedPickup
from nexus.modules.m14.models import GuardianRelationship as Link
from nexus.modules.m14.schemas import PaperIn, PaperOut, PaperRow
from nexus.modules.m14.writes import BLOCK, place


async def prepare(auth: Authorized, data: PaperIn) -> PaperOut:
    db = auth.ctx.db
    child = data.learner_person_id
    learner, today = await place(auth, child)
    person = await db.get_one(Person, child)
    if (
        learner.retention_state != "active"
        or learner.status not in {"enrolled", "on_leave"}
        or person.retention_state != "active"
    ):
        raise not_found()
    links = (
        await db.execute(
            select(
                Link.guardian_person_id,
                Link.pickup_right,
                Link.parental_responsibility,
                Link.effective_from,
                Link.effective_to,
                Person.legal_name,
                Person.phone,
                Person.is_minor,
                Person.retention_state,
            )
            .join(Person, Link.guardian_person_id == Person.id)
            .where(Link.learner_person_id == child)
            .order_by(Link.contact_priority, Link.id)
        )
    ).all()
    barred = {r.guardian_person_id for r in links if r.pickup_right == BLOCK}
    denied = {
        r.phone
        for r in links
        if r.phone
        and (
            r.pickup_right == BLOCK
            or (r.pickup_right == "not_allowed" and r.effective_from <= today <= (r.effective_to or today))
        )
    }
    rows = []
    cards = data.kind == "cards"
    for r in links:
        if (
            r.guardian_person_id in barred
            or r.is_minor
            or r.retention_state != "active"
            or not r.effective_from <= today <= (r.effective_to or today)
        ):
            continue
        if cards:
            if r.pickup_right == "allowed" and r.parental_responsibility and r.phone not in denied:
                rows.append(PaperRow(name=r.legal_name, phone=None))
        elif r.phone:
            rows.append(PaperRow(name=r.legal_name, phone=r.phone))
    if cards:
        picks = await db.scalars(
            select(AuthorisedPickup)
            .where(
                AuthorisedPickup.learner_person_id == child,
                AuthorisedPickup.valid_from <= today,
                AuthorisedPickup.valid_to.is_(None) | (AuthorisedPickup.valid_to >= today),
            )
            .order_by(AuthorisedPickup.id)
        )
        rows.extend(PaperRow(name=p.name, phone=None) for p in picks if p.phone not in denied)
    await audit(auth, "m14.print." + data.kind, "learner", learner.id, ["learnerPersonId", "kind"])
    return PaperOut(learner=person.legal_name, as_of=today, rows=rows)
