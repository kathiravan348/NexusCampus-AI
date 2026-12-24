"""Record-bound account invitations. Contact matching alone never chooses a person."""

from datetime import datetime
from zoneinfo import ZoneInfo

from sqlalchemy import select, text

from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Institution
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.models import Person, RoleProfile, User
from nexus.modules.m02.schemas import InviteUserIn, RoleOut
from nexus.modules.m02.service import READ_RESTRICTED, conflict, invalid, not_found
from nexus.modules.m13.models import Learner
from nexus.modules.m14.models import current_guardians


async def invite_person(
    auth: Authorized, data: InviteUserIn, role: RoleOut, email: str, now: datetime
) -> tuple[str, str]:
    db = auth.ctx.db
    if data.person_id is None:
        person_id = new_id("per")
        await db.execute(
            text(
                "INSERT INTO people (id, tenant_id, legal_name, is_minor, email, retention_state, created_at, "
                "updated_at) VALUES (:id, :t, :name, false, :e, 'active', :now, :now)"
            ),
            {"id": person_id, "t": auth.ctx.tenant.tenant_id, "name": data.legal_name.strip(), "e": email, "now": now},
        )
        return person_id, data.legal_name.strip()
    kind = role.name.lower()
    if not role.system or kind not in {"learner", "guardian"} or data.scope.kind != "own" or data.staff_profile:
        raise invalid("personId", "Choose the matching family role for this record")
    person = await db.get(Person, data.person_id, with_for_update=True)
    if not person or person.retention_state != "active" or person.id == auth.ctx.person_id:
        raise not_found()
    links = select(current_guardians.c.learner_person_id).where(current_guardians.c.guardian_person_id == person.id)
    if kind == "guardian" and (person.is_minor or not await db.scalar(links.limit(1))):
        raise not_found()
    # The resulting account can see every current child, including children at a different campus.
    children = await db.execute(select(Learner.institution_id, Learner.campus_id).where(Learner.person_id.in_(links)))
    places = {(institution_id, campus_id) for institution_id, campus_id in children}
    rows = await db.execute(
        select(RoleProfile, Institution)
        .join(Institution, Institution.id == RoleProfile.institution_id)
        .where(RoleProfile.person_id == person.id, RoleProfile.kind == kind, RoleProfile.status == "active")
        .with_for_update(read=True, of=RoleProfile)
    )
    active = False
    for profile, institution in rows:
        today = now.astimezone(ZoneInfo(institution.time_zone)).date()
        if profile.effective_from > today or (profile.effective_to and profile.effective_to < today):
            continue
        active = True
        places.add((institution.id, profile.campus_id))
    if not active:
        raise not_found()
    for institution_id, campus_id in places:
        rights = {"m02.user.invite", "m02.user.read", *role.permissions}
        if person.is_minor:
            rights.add(READ_RESTRICTED)
        for right in rights:
            if not await allowed_at(auth, right, institution_id, campus_id):
                raise not_found()
        if not await db.scalar(select(Institution.live_at).where(Institution.id == institution_id)):
            raise conflict("personId", "Institution is still in setup")
    if not person.email or person.email.strip().lower() != email or person.legal_name != data.legal_name.strip():
        raise invalid("personId", "The selected record no longer matches")
    if await db.scalar(select(User.id).where(User.person_id == person.id).limit(1)):
        raise conflict("personId", "This person already has an account")
    return person.id, person.legal_name
