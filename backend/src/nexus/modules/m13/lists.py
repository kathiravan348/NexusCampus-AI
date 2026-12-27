"""Filters, words and order of the list of learners (NEX-890). They narrow what a reader may see and never widen it."""

from typing import Annotated, Literal

from fastapi import Query
from sqlalchemy import Select, and_, or_, select

from nexus.core.bodies import parse_body
from nexus.core.schemas import Contract
from nexus.core.school_day import day_at
from nexus.core.search import Id, Ids, SearchPage, every_word, given
from nexus.modules.m02.lists import readable_people, shown_name
from nexus.modules.m02.models import Person
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m13.service import LearnerAccess

Text = Annotated[str | None, Query()]
_ORDER = {"name": shown_name, "number": Learner.learner_number, "admitted": Learner.admission_date}


class LearnerFilter(Contract):
    status: Literal["enrolled", "on_leave", "withdrawn", "transferred_out", "graduated", "alumni"] | None = None
    institution_id: Id | None = None
    class_group_id: Id | None = None
    ids: Ids | None = None
    person_ids: Ids | None = None
    role_profile_ids: Ids | None = None
    sort: Literal["name", "-name", "number", "-number", "admitted", "-admitted"] | None = None


class LearnerSearchIn(LearnerFilter, SearchPage):
    pass


def learner_filter(
    status: Text = None,
    institution_id: Annotated[str | None, Query(alias="institutionId")] = None,
    class_group_id: Annotated[str | None, Query(alias="classGroupId")] = None,
    ids: Text = None,
    person_ids: Annotated[str | None, Query(alias="personIds")] = None,
    role_profile_ids: Annotated[str | None, Query(alias="roleProfileIds")] = None,
    sort: Text = None,
) -> LearnerFilter:
    values = {
        "status": status,
        "institutionId": institution_id,
        "classGroupId": class_group_id,
        "ids": ids,
        "personIds": person_ids,
        "roleProfileIds": role_profile_ids,
        "sort": sort,
    }
    return parse_body(LearnerFilter, given(values, lists=("ids", "personIds", "roleProfileIds")))


def narrowed(access: LearnerAccess, wanted: LearnerFilter) -> Select[Learner]:
    query = access.query
    if wanted.status is not None:
        query = query.where(Learner.status == wanted.status)
    if wanted.institution_id is not None:
        query = query.where(Learner.institution_id == wanted.institution_id)
    if wanted.class_group_id is not None:
        now_in = select(Enrolment.learner_id).where(
            Enrolment.class_group_id == wanted.class_group_id,
            or_(Enrolment.effective_to.is_(None), Enrolment.effective_to >= day_at(Learner.institution_id)),
        )
        query = query.where(Learner.id.in_(now_in))
    if wanted.ids is not None:
        query = query.where(Learner.id.in_(wanted.ids))
    if wanted.person_ids is not None:
        query = query.where(Learner.person_id.in_(wanted.person_ids))
    if wanted.role_profile_ids is not None:
        query = query.where(Learner.role_profile_id.in_(wanted.role_profile_ids))
    by, back = (wanted.sort or "").removeprefix("-"), (wanted.sort or "").startswith("-")
    words = wanted.search if isinstance(wanted, LearnerSearchIn) else None
    if words is not None or by == "name":
        # A name this reader may not read stays empty: it is not found and does not decide the order.
        readable = Person.id.in_(readable_people(access.auth, access.family))
        query = query.outerjoin(Person, and_(Person.id == Learner.person_id, readable))
    if words is not None:
        query = query.where(every_word(words, Learner.learner_number, Person.legal_name, Person.preferred_name))
    if not by:
        return query.order_by(Learner.id)
    column = _ORDER[by]
    return query.order_by((column.desc() if back else column.asc()).nulls_last(), Learner.id)
