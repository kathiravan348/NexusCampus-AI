"""M14 mutations. Lock the learner before checking competing links and pickups."""

from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import func, or_, select

from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.core.vault import key_name
from nexus.modules.m01.models import Institution
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.models import GuardianLink, Person, RoleProfile
from nexus.modules.m02.service import audit, not_found
from nexus.modules.m13.models import Learner
from nexus.modules.m14.models import AuthorisedPickup, CourtRestrictionEnd, GuardianRelationship, Household
from nexus.modules.m14.schemas import GuardianEdit, GuardianIn, HouseholdIn, LiftIn, PickupEnd, PickupIn
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict

MANAGE = "m14.family.manage"
RESTRICTED = "m14.family.read_restricted"
BLOCK = "court_restricted"


def other(auth: Authorized, person: str) -> None:
    if person == auth.ctx.person_id:
        raise ApiError(403, "forbidden", "Cannot manage your own family link.")


async def place(auth: Authorized, child: str) -> tuple[Learner, date]:
    db = auth.ctx.db
    rows = (
        await db.scalars(select(Learner).where(Learner.person_id == child).order_by(Learner.id).with_for_update())
    ).all()
    if not rows:
        raise not_found()
    for row in rows:
        if not await allowed_at(auth, MANAGE, row.institution_id, row.campus_id):
            raise not_found()
    other(auth, child)
    zone = await db.scalar(select(Institution.time_zone).where(Institution.id == rows[0].institution_id))
    return rows[0], datetime.now(UTC).astimezone(ZoneInfo(zone or "UTC")).date()


async def adult(auth: Authorized, person_id: str) -> Person:
    other(auth, person_id)
    person = await auth.ctx.db.get(Person, person_id)
    if not person or person.is_minor or person.retention_state != "active":
        raise not_found()
    return person


async def household(auth: Authorized, data: HouseholdIn, identity: str | None = None) -> str:
    db = auth.ctx.db
    row = await db.get(Household, identity, with_for_update=True) if identity else None
    if identity and not row:
        raise not_found()
    for child in sorted(set(data.learner_person_ids).union(row.learner_person_ids if row else [])):
        await place(auth, child)
    for person in data.guardian_person_ids:
        await adult(auth, person)
        if person in data.learner_person_ids:
            raise invalid("guardianPersonIds", "A guardian cannot be the learner")
    if not row:
        row = Household(id=new_id("hh"), tenant_id=auth.ctx.tenant.tenant_id)
        db.add(row)
    for field, value in data.model_dump().items():
        setattr(row, field, value)
    row.updated_at = datetime.now(UTC)
    await db.flush()
    action = "m14.household.update" if identity else "m14.household.create"
    await audit(auth, action, "household", row.id, list(data.model_dump(by_alias=True)))
    return row.id


async def person_for(auth: Authorized, data: GuardianIn) -> Person:
    db = auth.ctx.db
    if data.guardian_person_id:
        return await adult(auth, data.guardian_person_id)
    new = data.new_guardian
    if new is None:
        raise invalid("newGuardian", "Choose a guardian")
    matches = select(Person.id).where(
        or_(Person.phone == (new.phone or ""), func.lower(Person.email) == (new.email or "").lower())
    )
    ids = set(await db.scalars(matches))
    if auth.ctx.person_id in ids:
        raise ApiError(403, "forbidden", "Cannot manage your own family link.")
    if ids and not new.confirmed_distinct:
        raise conflict("newGuardian", "Confirm this is a different person")
    person = Person(
        id=new_id("per"),
        tenant_id=auth.ctx.tenant.tenant_id,
        legal_name=new.legal_name,
        phone=new.phone,
        email=new.email,
        is_minor=False,
        retention_state="active",
    )
    return person


async def link(auth: Authorized, learner: Learner, person: Person, start: date) -> None:
    db = auth.ctx.db
    tenant = auth.ctx.tenant.tenant_id
    pair = (person.id, learner.person_id)
    if not await db.get(GuardianLink, pair):
        db.add(GuardianLink(tenant_id=tenant, guardian_person_id=person.id, learner_person_id=learner.person_id))
    profiles = select(RoleProfile.id).where(
        RoleProfile.person_id == person.id,
        RoleProfile.institution_id == learner.institution_id,
        RoleProfile.kind == "guardian",
        RoleProfile.effective_to.is_(None),
    )
    if not await db.scalar(profiles):
        db.add(
            RoleProfile(
                id=new_id("rp"),
                tenant_id=tenant,
                person_id=person.id,
                institution_id=learner.institution_id,
                campus_id=learner.campus_id,
                kind="guardian",
                status="active",
                effective_from=start,
            )
        )


async def restricted(auth: Authorized, learner: Learner) -> None:
    rows = await auth.ctx.db.scalars(select(Learner).where(Learner.person_id == learner.person_id))
    for row in rows:
        if not await allowed_at(auth, RESTRICTED, row.institution_id, row.campus_id):
            raise ApiError(403, "forbidden", "Restricted family permission required.")


async def check_pair(
    auth: Authorized, row: GuardianRelationship, person: Person, data: GuardianEdit, today: date
) -> None:
    rel = GuardianRelationship
    others = (
        select(rel)
        .join(Person, Person.id == rel.guardian_person_id)
        .where(
            rel.learner_person_id == row.learner_person_id,
            rel.id != row.id,
            or_(
                rel.guardian_person_id == person.id,
                Person.phone == (person.phone or ""),
                func.lower(Person.email) == (person.email or "").lower(),
            ),
        )
    )
    for old in await auth.ctx.db.scalars(others):
        same = old.guardian_person_id == person.id
        overlap = (data.effective_to or date.max) >= old.effective_from and (
            old.effective_to or date.max
        ) >= data.effective_from
        if old.pickup_right == BLOCK or (
            same and (overlap or (data.pickup_right == BLOCK and (old.effective_to or date.max) >= today))
        ):
            raise conflict("guardianPersonId", "Conflicting relationship or restriction")
    if data.pickup_right == BLOCK and person.phone:
        pickups = select(AuthorisedPickup.id).where(
            AuthorisedPickup.learner_person_id == row.learner_person_id,
            AuthorisedPickup.phone == person.phone,
            or_(AuthorisedPickup.valid_to.is_(None), AuthorisedPickup.valid_to >= today),
        )
        if await auth.ctx.db.scalar(pickups):
            raise conflict("phone", "End the conflicting pickup first")


async def guardian(auth: Authorized, data: GuardianEdit, cipher: FieldCipher, identity: str | None = None) -> str:
    db = auth.ctx.db
    tenant = auth.ctx.tenant.tenant_id
    if isinstance(data, GuardianIn):
        learner, today = await place(auth, data.learner_person_id)
        person = await person_for(auth, data)
        if learner.person_id == person.id:
            raise invalid("guardianPersonId", "Guardian must differ from learner")
        row = GuardianRelationship(
            id=new_id("gr"), tenant_id=tenant, guardian_person_id=person.id, learner_person_id=learner.person_id
        )
    else:
        existing = await db.get(GuardianRelationship, identity, with_for_update=True)
        if not existing:
            raise not_found()
        row = existing
        learner, today = await place(auth, row.learner_person_id)
        person = await adult(auth, row.guardian_person_id)
        if row.effective_to and row.effective_to < today:
            raise conflict("effectiveTo", "Ended relationships cannot change")
        if row.pickup_right == BLOCK and data.pickup_right != BLOCK:
            raise conflict("pickupRight", "Lift the restriction with proof")
    if data.pickup_right == BLOCK:
        await restricted(auth, learner)
    await check_pair(auth, row, person, data, today)
    if isinstance(data, GuardianIn):
        if data.new_guardian:
            db.add(person)
            await db.flush()
        await link(auth, learner, person, data.effective_from)
        db.add(row)
    for field in GuardianEdit.model_fields:
        if field != "court_order_note":
            setattr(row, field, getattr(data, field))
    row.court_order_note = (
        await cipher.encrypt(
            key_name(tenant, "tenant_data"), "guardian_relationships.court_order_note", data.court_order_note
        )
        if data.court_order_note
        else None
    )
    row.updated_at = datetime.now(UTC)
    await db.flush()
    await audit(
        auth,
        "m14.guardianRelationship.update" if identity else "m14.guardianRelationship.create",
        "guardianRelationship",
        row.id,
        list(data.model_dump(by_alias=True)),
    )
    return row.id


async def lift(auth: Authorized, identity: str, data: LiftIn, cipher: FieldCipher) -> str:
    db = auth.ctx.db
    row = await db.get(GuardianRelationship, identity, with_for_update=True)
    if not row:
        raise not_found()
    other(auth, row.guardian_person_id)
    learner, today = await place(auth, row.learner_person_id)
    await restricted(auth, learner)
    if row.pickup_right != BLOCK or not row.court_order_note:
        raise conflict("pickupRight", "No restriction to lift")
    proof = await cipher.encrypt(key_name(row.tenant_id, "tenant_data"), "court_restriction_ends.proof", data.proof)
    db.add(
        CourtRestrictionEnd(
            id=new_id("cre"),
            tenant_id=row.tenant_id,
            relationship_id=row.id,
            staff_person_id=auth.ctx.person_id,
            ended_on=today,
            old_note=row.court_order_note,
            proof=proof,
        )
    )
    row.pickup_right = data.pickup_right
    row.court_order_note = None
    row.updated_at = datetime.now(UTC)
    await db.flush()
    await audit(
        auth,
        "m14.guardianRelationship.lift",
        "guardianRelationship",
        row.id,
        ["proof", "pickupRight", "courtOrderNote"],
    )
    return row.id


async def pickup(auth: Authorized, data: PickupIn) -> str:
    await place(auth, data.learner_person_id)
    db = auth.ctx.db
    blocked = (
        select(GuardianRelationship.id)
        .join(Person, GuardianRelationship.guardian_person_id == Person.id)
        .where(
            GuardianRelationship.learner_person_id == data.learner_person_id,
            GuardianRelationship.pickup_right == BLOCK,
            Person.phone == data.phone,
        )
    )
    if await db.scalar(blocked):
        raise conflict("phone", "Pickup restricted")
    row = AuthorisedPickup(
        id=new_id("ap"), tenant_id=auth.ctx.tenant.tenant_id, added_by_person_id=auth.ctx.person_id, **data.model_dump()
    )
    db.add(row)
    await db.flush()
    await audit(auth, "m14.authorisedPickup.create", "authorisedPickup", row.id, list(data.model_dump(by_alias=True)))
    return row.id


async def end_pickup(auth: Authorized, identity: str, data: PickupEnd) -> str:
    db = auth.ctx.db
    row = await db.get(AuthorisedPickup, identity, with_for_update=True)
    if not row:
        raise not_found()
    await place(auth, row.learner_person_id)
    if data.valid_to < row.valid_from or (row.valid_to and data.valid_to > row.valid_to):
        raise invalid("validTo", "Invalid last day")
    row.valid_to = data.valid_to
    await db.flush()
    await audit(auth, "m14.authorisedPickup.end", "authorisedPickup", row.id, ["validTo"])
    return row.id
