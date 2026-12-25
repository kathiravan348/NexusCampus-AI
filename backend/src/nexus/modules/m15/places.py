"""Rows a staff right reaches: the classes and learners of the group, institution, campus or class it was given for."""

from sqlalchemy import Select, or_, select

from nexus.core.permissions import Authorized
from nexus.modules.m01.places import in_places
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m15.models import ClassGroup, SubjectOffering


def _own_classes(auth: Authorized, permission: str) -> list[str]:
    return [scope.target_id for scope in auth.grants.scopes(permission) if scope.kind == "class" and scope.target_id]


def classes_at(auth: Authorized, permission: str) -> Select[str]:
    place = in_places(auth, permission, ClassGroup.institution_id, ClassGroup.campus_id)
    return select(ClassGroup.id).where(or_(place, ClassGroup.id.in_(_own_classes(auth, permission))))


def offerings_at(auth: Authorized, permission: str) -> Select[str]:
    return select(SubjectOffering.id).where(SubjectOffering.class_group_id.in_(classes_at(auth, permission)))


def learners_at(auth: Authorized, permission: str) -> Select[str]:
    place = in_places(auth, permission, Learner.institution_id, Learner.campus_id)
    members = select(Enrolment.learner_id).where(Enrolment.class_group_id.in_(_own_classes(auth, permission)))
    return select(Learner.id).where(or_(place, Learner.id.in_(members)))
