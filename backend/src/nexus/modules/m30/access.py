"""Who sees and who manages a course space, for courses, homework, tests and live classes (NEX-918, D359)."""

from dataclasses import dataclass

from sqlalchemy import ColumnElement, and_, exists, false, func, null, or_, select
from sqlalchemy.dialects.postgresql import array

from nexus.core.permissions import Authorized
from nexus.modules.m01.places import in_places
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m15.models import ClassGroup
from nexus.modules.m15.places import classes_at
from nexus.modules.m30.models import CourseSpace


@dataclass(frozen=True)
class Access:
    """The mock's `learningSpaceAccess`: managers see the spaces at the places of their right (NEX-918); everyone sees
    the published spaces they teach or are enrolled in."""

    #: The right to manage holds for an institution or more: also for rows without a space.
    wide: bool
    #: Spaces the caller manages, as a condition on `CourseSpace`.
    managed: ColumnElement[bool]
    staff_ids: list[str]
    learner_ids: list[str]

    def teaches(self, space: CourseSpace) -> bool:
        return any(profile in self.staff_ids for profile in space.staff_profile_ids)

    async def manages(self, auth: Authorized, space: CourseSpace | None) -> bool:
        if space is None:
            return self.wide
        return (
            await auth.ctx.db.scalar(select(CourseSpace.id).where(CourseSpace.id == space.id, self.managed)) is not None
        )

    async def reads_class(self, auth: Authorized, space: CourseSpace | None) -> bool:
        if space is not None and self.teaches(space):
            return True
        return not self.learner_ids and await self.manages(auth, space)

    def visible(self) -> ColumnElement[bool]:
        teaching = (
            CourseSpace.staff_profile_ids.overlap(
                array(self.staff_ids, type_=CourseSpace.staff_profile_ids.type.item_type)
            )
            if self.staff_ids
            else false()
        )
        enrolled = (
            exists().where(
                Enrolment.learner_id.in_(self.learner_ids),
                Enrolment.class_group_id == func.any(CourseSpace.class_group_ids),
                or_(CourseSpace.academic_year_id.is_(None), Enrolment.academic_year_id == CourseSpace.academic_year_id),
            )
            if self.learner_ids
            else false()
        )
        return or_(self.managed, and_(CourseSpace.status == "published", or_(teaching, enrolled)))


def is_wide(auth: Authorized, permission: str) -> bool:
    """The right holds for a whole institution or more, not only for a campus or some classes."""
    return any(scope.kind in ("group", "institution") for scope in auth.grants.scopes(permission))


def managed_spaces(auth: Authorized, permission: str, staff_ids: list[str]) -> ColumnElement[bool]:
    """Spaces of the classes at a place of the right, those without a class at its institutions, those one teaches."""
    if not auth.grants.has(permission):
        return false()
    classes = select(ClassGroup.id).where(
        ClassGroup.id == func.any(CourseSpace.class_group_ids), ClassGroup.id.in_(classes_at(auth, permission))
    )
    whole = and_(
        func.cardinality(CourseSpace.class_group_ids) == 0,
        in_places(auth, permission, CourseSpace.institution_id, null()),
    )
    return or_(CourseSpace.staff_profile_ids.overlap(staff_ids), classes.exists(), whole)


async def access(auth: Authorized, manage: str) -> Access:
    db, person = auth.ctx.db, auth.ctx.person_id
    staff = await db.scalars(select(RoleProfile.id).where(RoleProfile.person_id == person, RoleProfile.kind == "staff"))
    learners = await db.scalars(select(Learner.id).where(Learner.person_id == person))
    staff_ids = list(staff)
    return Access(is_wide(auth, manage), managed_spaces(auth, manage, staff_ids), staff_ids, list(learners))
