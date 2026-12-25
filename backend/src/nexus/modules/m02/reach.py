"""People a staff right reaches (NEX-880): families and applicants at its places, and every colleague."""

from sqlalchemy import Select, func, or_, select

from nexus.core.permissions import Authorized
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m12.models import Application
from nexus.modules.m12.places import applications_at
from nexus.modules.m13.models import Learner
from nexus.modules.m14.models import GuardianRelationship
from nexus.modules.m15.places import learners_at


def family_people_at(auth: Authorized, permission: str) -> list[Select[str]]:
    """Learners, their guardians and applicants at the places of `permission`."""
    learners = select(Learner.person_id).where(Learner.id.in_(learners_at(auth, permission)))
    applications = Application.id.in_(applications_at(auth, permission))
    return [
        learners,
        select(GuardianRelationship.guardian_person_id).where(GuardianRelationship.learner_person_id.in_(learners)),
        select(Application.applicant_person_id).where(applications),
        select(func.unnest(Application.guardian_person_ids)).where(applications),
    ]


def people_at(auth: Authorized, permission: str, family: set[str]) -> Select[str]:
    """Colleagues, people without a family record, the reader's own family, and families at the reader's places."""
    records = [
        select(Learner.person_id),
        select(GuardianRelationship.guardian_person_id),
        select(Application.applicant_person_id),
        select(func.unnest(Application.guardian_person_ids)),
    ]
    staff = select(RoleProfile.person_id).where(RoleProfile.kind == "staff")
    return select(Person.id).where(
        or_(
            Person.id.in_(family),
            Person.id.in_(staff),
            *(Person.id.in_(people) for people in family_people_at(auth, permission)),
            ~or_(*(Person.id.in_(people) for people in records)),
        )
    )
