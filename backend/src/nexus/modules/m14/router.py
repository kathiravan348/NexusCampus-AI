"""Tenant-scoped M14 family reads."""

from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy import Select, func, or_, select

from nexus.core.bodies import parse_body
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.core.search import SearchPage, every_word
from nexus.modules.m02.lists import readable_people
from nexus.modules.m02.models import Person
from nexus.modules.m02.service import family_of
from nexus.modules.m13.models import Learner
from nexus.modules.m14.models import AuthorisedPickup, GuardianRelationship, Household
from nexus.modules.m14.schemas import AuthorisedPickupOut, GuardianRelationshipOut, HouseholdOut
from nexus.modules.m14.service import FamilyScope, family_scope, relationship_views, visible_people
from nexus.modules.m15.service import read_page
from nexus.modules.m83.keys import cipher_of

guard = Depends(require(None, "M14", any_of=("m14.family.read",)), scope="function")
router = APIRouter(prefix="/api/v1", tags=["m14 families"], dependencies=[guard])
Viewer = Annotated[Authorized, guard]
Paging = Annotated[PageQuery, Depends(page_query)]
LearnerId = Annotated[str | None, Query(alias="learnerPersonId")]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]


async def viewer_scope(auth: Viewer) -> FamilyScope:
    return await family_scope(auth)


Scope = Annotated[FamilyScope, Depends(viewer_scope, scope="function")]


async def learner_filter(scope: Scope, learner_id: LearnerId = None) -> Select[str]:
    return await visible_people(scope, learner_id)


People = Annotated[Select[str], Depends(learner_filter, scope="function")]


@router.get("/households")
async def households(scope: Scope, page: Paging) -> Page[HouseholdOut]:
    return await _households(scope, page)


@router.post("/households/search")
async def search_households(scope: Scope, body: Annotated[Any, Body()]) -> Page[HouseholdOut]:
    """Families by their name or the name of a member the reader may read; a `POST` keeps names out of addresses."""
    wanted = parse_body(SearchPage, body)
    return await _households(scope, wanted.paging, wanted.search)


async def _households(scope: FamilyScope, page: PageQuery, words: str | None = None) -> Page[HouseholdOut]:
    here = Household.learner_person_ids.overlap(func.array(scope.learners.scalar_subquery()))
    query = select(Household).where(here)
    db = scope.auth.ctx.db
    if words is not None:
        family = await family_of(db, scope.auth.ctx.person_id)
        named_so = readable_people(scope.auth, family).where(
            every_word(words, Person.legal_name, Person.preferred_name)
        )
        # A brother or sister out of reach finds nothing: their name is not shown either.
        learners = scope.learners.where(Learner.person_id.in_(named_so))
        query = query.where(
            or_(
                every_word(words, Household.name),
                Household.learner_person_ids.overlap(func.array(learners.scalar_subquery())),
                Household.guardian_person_ids.overlap(func.array(named_so.scalar_subquery())),
            )
        )
    order = (func.lower(Household.name), Household.id) if words is not None else (Household.id,)
    query = query.order_by(*order)
    found = await read_page(db, query, HouseholdOut, page)
    named = {person for row in found.items for person in row.learner_person_ids}
    near = set(await db.scalars(scope.learners.where(Learner.person_id.in_(named)))) if named else set()
    # A brother or sister out of reach is not named (NEX-880).
    rows = [
        row.model_copy(update={"learner_person_ids": [who for who in row.learner_person_ids if who in near]})
        for row in found.items
    ]
    return Page.of(rows, found.total, page)


@router.get("/guardian-relationships")
async def guardian_relationships(
    auth: Viewer, people: People, page: Paging, cipher: Cipher, learner_id: LearnerId = None
) -> Page[GuardianRelationshipOut]:
    query = select(GuardianRelationship).where(GuardianRelationship.learner_person_id.in_(people))
    db = auth.ctx.db
    total = await db.scalar(select(func.count()).select_from(query.subquery()))
    rows = await db.scalars(query.order_by(GuardianRelationship.id).limit(page.page_size).offset(page.offset))
    items = await relationship_views(auth, rows.all(), cipher, learner_id)
    return Page.of(items, total or 0, page)


@router.get("/authorised-pickups")
async def authorised_pickups(auth: Viewer, people: People, page: Paging) -> Page[AuthorisedPickupOut]:
    query = select(AuthorisedPickup).where(AuthorisedPickup.learner_person_id.in_(people)).order_by(AuthorisedPickup.id)
    return await read_page(auth.ctx.db, query, AuthorisedPickupOut, page)
