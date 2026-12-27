"""Filters, words and order of the lists of people (NEX-890) and accounts (NEX-893).

They narrow what a reader may see and never widen it."""

from typing import Annotated, Any, Literal

from fastapi import Query
from sqlalchemy import Select, func, select

from nexus.core.bodies import parse_body
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.core.search import Ids, SearchPage, every_word, given
from nexus.modules.m02.models import Person, RoleProfile, User
from nexus.modules.m02.reach import people_at

READ = "m02.user.read"
Text = Annotated[str | None, Query()]
#: What the screens show first.
shown_name = func.lower(func.coalesce(Person.preferred_name, Person.legal_name))


class PersonFilter(Contract):
    kind: Literal["staff", "guardian", "learner", "alumni", "external"] | None = None
    ids: Ids | None = None
    sort: Literal["name", "-name"] | None = None


class PersonSearchIn(PersonFilter, SearchPage):
    pass


class UserFilter(Contract):
    status: Literal["invited", "active", "suspended", "locked"] | None = None
    ids: Ids | None = None
    sort: Literal["name", "-name", "lastSignIn", "-lastSignIn"] | None = None


class UserSearchIn(UserFilter, SearchPage):
    pass


def user_filter(status: Text = None, ids: Text = None, sort: Text = None) -> UserFilter:
    return parse_body(UserFilter, given({"status": status, "ids": ids, "sort": sort}, lists=("ids",)))


def person_filter(kind: Text = None, ids: Text = None, sort: Text = None) -> PersonFilter:
    return parse_body(PersonFilter, given({"kind": kind, "ids": ids, "sort": sort}, lists=("ids",)))


def readable_people(auth: Authorized, family: set[str]) -> Select[str]:
    """People whose name this reader may read; without `m02.user.read` only the own family."""
    if auth.grants.has(READ):
        return people_at(auth, READ, family)
    return select(Person.id).where(Person.id.in_(family))


class StaffNameFilter(Contract):
    ids: Ids


def staff_name_filter(ids: Text = None) -> StaffNameFilter:
    return parse_body(StaffNameFilter, given({"ids": ids}, lists=("ids",)))


def colleague_names(auth: Authorized, wanted: StaffNameFilter) -> Select[Any]:
    """Names of the staff asked for, for staff and readers of people; nobody else gets a row (D362)."""
    columns: list[Any] = [RoleProfile.id.label("staff_profile_id"), Person.legal_name.label("name")]
    names = (
        select(*columns)
        .join(Person, Person.id == RoleProfile.person_id)
        .where(RoleProfile.kind == "staff", RoleProfile.id.in_(wanted.ids))
        .order_by(RoleProfile.id)
    )
    if auth.grants.has(READ):
        return names
    own = select(RoleProfile.id).where(
        RoleProfile.person_id == auth.ctx.person_id, RoleProfile.kind == "staff", RoleProfile.status == "active"
    )
    return names.where(own.exists())


def narrowed[T: tuple[object, ...]](query: Select[T], wanted: PersonFilter) -> Select[T]:
    if wanted.kind is not None:
        holds = select(RoleProfile.person_id).where(RoleProfile.kind == wanted.kind, RoleProfile.status == "active")
        query = query.where(Person.id.in_(holds))
    if wanted.ids is not None:
        query = query.where(Person.id.in_(wanted.ids))
    if isinstance(wanted, PersonSearchIn):
        query = query.where(every_word(wanted.search, Person.legal_name, Person.preferred_name))
    if wanted.sort is None:
        return query.order_by(Person.created_at, Person.id)
    return query.order_by(shown_name.desc() if wanted.sort.startswith("-") else shown_name, Person.id)


def narrowed_users[T: tuple[object, ...]](query: Select[T], wanted: UserFilter) -> Select[T]:
    """`query` holds only accounts of people whose name the reader may read, so words and order may use the name."""
    query = query.join(Person, Person.id == User.person_id)
    if wanted.status is not None:
        query = query.where(User.status == wanted.status)
    if wanted.ids is not None:
        query = query.where(User.id.in_(wanted.ids))
    if isinstance(wanted, UserSearchIn):
        query = query.where(every_word(wanted.search, Person.legal_name, Person.preferred_name, User.email))
    if wanted.sort is None:
        return query.order_by(User.created_at, User.id)
    column = shown_name if wanted.sort.endswith("name") else User.last_sign_in_at
    return query.order_by((column.desc() if wanted.sort.startswith("-") else column.asc()).nulls_last(), User.id)
