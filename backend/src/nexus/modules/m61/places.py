"""Health records a staff right reaches: by the learner, and for visits and incidents also by their campus (NEX-881)."""

from sqlalchemy import ColumnElement, and_, false, or_, select

from nexus.core.models import Base
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Campus
from nexus.modules.m01.places import in_places
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m15.places import learners_at
from nexus.modules.m47.service import not_found
from nexus.modules.m61.models import (
    Allergy,
    ClinicVisit,
    HealthFile,
    HealthIncident,
    Immunisation,
    MedicationAdministration,
    MedicationOrder,
)

LEARNER_ROWS = (Allergy, HealthFile, Immunisation, MedicationOrder)


def reaches(auth: Authorized, model: type[Base], *rights: str) -> ColumnElement[bool]:
    """Rows of `model` at a place of one of `rights`."""
    return or_(false(), *(_reaches(auth, model, right) for right in rights))


def _reaches(auth: Authorized, model: type[Base], right: str) -> ColumnElement[bool]:
    learners = learners_at(auth, right)
    campuses = select(Campus.id).where(in_places(auth, right, Campus.institution_id, Campus.id))
    if model is ClinicVisit:
        patients = (
            select(RoleProfile.id)
            .join(Learner, Learner.person_id == RoleProfile.person_id)
            .where(RoleProfile.kind == "learner", Learner.id.in_(learners))
        )
        return or_(
            ClinicVisit.campus_id.in_(campuses),
            and_(ClinicVisit.patient_kind == "learner", ClinicVisit.patient_ref_id.in_(patients)),
        )
    if model is HealthIncident:
        return or_(HealthIncident.campus_id.in_(campuses), HealthIncident.learner_id.in_(learners))
    if model is MedicationAdministration:
        orders = select(MedicationOrder.id).where(MedicationOrder.learner_id.in_(learners))
        return MedicationAdministration.order_id.in_(orders)
    for known in LEARNER_ROWS:
        if model is known:
            return known.learner_id.in_(learners)
    return false()


async def learner_within(auth: Authorized, learner_id: str, *rights: str) -> bool:
    if "\x00" in learner_id:
        return False
    here = or_(false(), *(Learner.id.in_(learners_at(auth, right)) for right in rights))
    return await auth.ctx.db.scalar(select(Learner.id).where(Learner.id == learner_id, here)) is not None


async def require_learner_at(auth: Authorized, learner_id: str | None, *rights: str) -> None:
    """`404` for a learner filter outside the reader's places, as for an unknown one."""
    if learner_id is not None and not await learner_within(auth, learner_id, *rights):
        raise not_found()


async def campus_within(auth: Authorized, campus_id: str, right: str) -> bool:
    place = in_places(auth, right, Campus.institution_id, Campus.id)
    return await auth.ctx.db.scalar(select(Campus.id).where(Campus.id == campus_id, place)) is not None
