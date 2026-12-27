"""M02 read routes (NEX-048): people (masked), users, roles, permissions, role assignments, sessions."""

from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy import Select, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.bodies import parse_body
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import CATALOGUE, Authorized, require
from nexus.core.schemas import Contract
from nexus.core.search import Ids, given
from nexus.modules.m02.lists import (
    READ,
    PersonFilter,
    PersonSearchIn,
    StaffNameFilter,
    UserFilter,
    UserSearchIn,
    colleague_names,
    narrowed,
    narrowed_users,
    person_filter,
    readable_people,
    staff_name_filter,
    user_filter,
)
from nexus.modules.m02.models import Person, User
from nexus.modules.m02.reach import family_people_at, people_at
from nexus.modules.m02.schemas import (
    PermissionOut,
    PersonOut,
    RoleAssignmentOut,
    RoleOut,
    ScopeOut,
    SessionOut,
    StaffNameOut,
    UserOut,
)
from nexus.modules.m02.service import (
    HOLDS_STAFF_ROLE,
    NO_STAFF_PROFILE,
    READ_RESTRICTED,
    SESSIONS_SELECT,
    USERS_SELECT,
    family_of,
    mask,
    role_out,
)

router = APIRouter(prefix="/api/v1", tags=["m02 users & access"])
Paging = Annotated[PageQuery, Depends(page_query)]
Anyone = Annotated[Authorized, Depends(require(None, "M02", any_of=("m02.user.read",)), scope="function")]
Colleague = Annotated[Authorized, Depends(require(None, "M02", people_only=True), scope="function")]
UserReader = Annotated[Authorized, Depends(require("m02.user.read", "M02"), scope="function")]
UserManager = Annotated[Authorized, Depends(require("m02.user.invite", "M02"), scope="function")]
RoleManager = Annotated[Authorized, Depends(require("m02.role.manage", "M02"), scope="function")]


async def _page(
    db: AsyncSession, sql: str, where: str, params: dict[str, Any], page: PageQuery
) -> tuple[list[Any], int]:
    total = (await db.execute(text(f"SELECT count(*) FROM ({sql} {where}) t"), params)).scalar_one()  # noqa: S608
    rows = (
        (
            await db.execute(
                text(f"{sql} {where} ORDER BY created_at, id LIMIT :limit OFFSET :offset"),
                {**params, "limit": page.page_size, "offset": page.offset},
            )
        )
        .mappings()
        .all()
    )
    return [dict(r) for r in rows], int(total)


async def _rows(db: AsyncSession, query: Select[Any], page: PageQuery) -> tuple[list[dict[str, Any]], int]:
    total = await db.scalar(select(func.count()).select_from(query.order_by(None).subquery()))
    rows = await db.execute(query.limit(page.page_size).offset(page.offset))
    return [dict(row) for row in rows.mappings()], total or 0


@router.get("/people", response_model=Page[PersonOut])
async def people(
    auth: Anyone, page: Paging, wanted: Annotated[PersonFilter, Depends(person_filter)]
) -> Page[PersonOut]:
    """Everyone may list people; without `m02.user.read` only themselves and their linked learners."""
    return await _people(auth, wanted, page)


@router.post("/people/search", response_model=Page[PersonOut])
async def search_people(auth: Anyone, body: Annotated[Any, Body()]) -> Page[PersonOut]:
    """People by typed words; a `POST`, so that no name stands in an address or a log."""
    wanted = parse_body(PersonSearchIn, body)
    return await _people(auth, wanted, wanted.paging)


async def _people(auth: Authorized, wanted: PersonFilter, page: PageQuery) -> Page[PersonOut]:
    db = auth.ctx.db
    family = await family_of(db, auth.ctx.person_id)
    query = select(*(getattr(Person, key) for key in PersonOut.model_fields))
    query = narrowed(query.where(Person.id.in_(readable_people(auth, family))), wanted)
    rows, total = await _rows(db, query, page)
    children = [row["id"] for row in rows if row["is_minor"]]
    open_to = set(family)
    for people in family_people_at(auth, READ_RESTRICTED) if children else ():
        open_to |= set(await db.scalars(select(Person.id).where(Person.id.in_(children), Person.id.in_(people))))
    return Page.of([mask(row, open_to) for row in rows], total, page)


@router.get("/users", response_model=Page[UserOut])
async def users(auth: UserReader, page: Paging, wanted: Annotated[UserFilter, Depends(user_filter)]) -> Page[UserOut]:
    return await _users(auth, wanted, page)


@router.post("/users/search", response_model=Page[UserOut])
async def search_users(auth: UserReader, body: Annotated[Any, Body()]) -> Page[UserOut]:
    """Accounts by typed name or email; a `POST`, so that neither stands in an address or a log."""
    wanted = parse_body(UserSearchIn, body)
    return await _users(auth, wanted, wanted.paging)


async def _users(auth: Authorized, wanted: UserFilter, page: PageQuery) -> Page[UserOut]:
    family = await family_of(auth.ctx.db, auth.ctx.person_id)
    query = select(*(getattr(User, key) for key in UserOut.model_fields))
    query = query.where(User.person_id.in_(people_at(auth, READ, family)))
    rows, total = await _rows(auth.ctx.db, narrowed_users(query, wanted), page)
    return Page.of([UserOut.model_validate(r) for r in rows], total, page)


@router.get("/staff-names", response_model=Page[StaffNameOut])
async def staff_names(
    auth: Colleague, page: Paging, wanted: Annotated[StaffNameFilter, Depends(staff_name_filter)]
) -> Page[StaffNameOut]:
    """Names of up to 100 staff by staff profile, for their colleagues (NEX-916)."""
    rows, total = await _rows(auth.ctx.db, colleague_names(auth, wanted), page)
    return Page.of([StaffNameOut.model_validate(r) for r in rows], total, page)


@router.get("/users/without-staff-profile", response_model=Page[UserOut])
async def users_without_staff_profile(auth: UserManager, page: Paging) -> Page[UserOut]:
    """Accounts with a role that staff hold and no staff profile: they cannot record anything yet (NEX-786)."""
    where = f"WHERE {HOLDS_STAFF_ROLE} AND {NO_STAFF_PROFILE}"
    rows, total = await _page(auth.ctx.db, USERS_SELECT, where, {}, page)
    return Page.of([UserOut.model_validate(r) for r in rows], total, page)


@router.get("/roles", response_model=Page[RoleOut])
async def roles(auth: RoleManager, page: Paging) -> Page[RoleOut]:
    rows, total = await _page(auth.ctx.db, "SELECT id, created_at FROM roles", "", {}, page)
    out = [await role_out(auth.ctx.db, r["id"]) for r in rows]
    return Page.of([r for r in out if r is not None], total, page)


@router.get("/permissions", response_model=Page[PermissionOut])
async def permissions(auth: RoleManager, page: Paging) -> Page[PermissionOut]:
    items = [
        PermissionOut(code=p.code, module_id=p.module_id, sensitive=p.sensitive, description_key=p.description_key)
        for p in CATALOGUE
    ]
    return Page.of(items[page.offset : page.offset + page.page_size], len(items), page)


class AssignmentFilter(Contract):
    user_ids: Ids | None = None


@router.get("/role-assignments", response_model=Page[RoleAssignmentOut])
async def role_assignments(
    auth: RoleManager, page: Paging, user_ids: Annotated[str | None, Query(alias="userIds")] = None
) -> Page[RoleAssignmentOut]:
    wanted = parse_body(AssignmentFilter, given({"userIds": user_ids}, lists=("userIds",)))
    sql = (
        "SELECT id, tenant_id, user_id, role_id, scope_kind, scope_target_id, academic_year_id, "
        "effective_from, effective_to, granted_by, created_at FROM role_assignments"
    )
    where = "" if wanted.user_ids is None else "WHERE user_id = ANY(:users)"
    rows, total = await _page(auth.ctx.db, sql, where, {"users": wanted.user_ids} if where else {}, page)
    return Page.of([assignment_out(r) for r in rows], total, page)


def assignment_out(row: dict[str, Any]) -> RoleAssignmentOut:
    return RoleAssignmentOut(
        scope=ScopeOut(kind=row["scope_kind"], target_id=row["scope_target_id"]),
        **{k: v for k, v in row.items() if not k.startswith("scope_")},
    )


@router.get("/sessions", response_model=Page[SessionOut])
async def sessions(auth: Anyone, page: Paging) -> Page[SessionOut]:
    """All of the tenant's sessions with `m02.user.invite`, else the caller's own."""
    sql = SESSIONS_SELECT
    if auth.grants.has("m02.user.invite"):
        rows, total = await _page(auth.ctx.db, sql, "", {}, page)
    else:
        rows, total = await _page(auth.ctx.db, sql, "WHERE user_id = :u", {"u": auth.ctx.user_id}, page)
    return Page.of([SessionOut.model_validate(r) for r in rows], total, page)
