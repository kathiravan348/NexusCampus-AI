"""M02 read routes (NEX-048): people (masked), users, roles, permissions, role assignments, sessions."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends
from sqlalchemy import Select, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import CATALOGUE, Authorized, require
from nexus.modules.m02.models import Person, User
from nexus.modules.m02.reach import family_people_at, people_at
from nexus.modules.m02.schemas import (
    PermissionOut,
    PersonOut,
    RoleAssignmentOut,
    RoleOut,
    ScopeOut,
    SessionOut,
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

READ = "m02.user.read"
router = APIRouter(prefix="/api/v1", tags=["m02 users & access"])
Paging = Annotated[PageQuery, Depends(page_query)]
Anyone = Annotated[Authorized, Depends(require(None, "M02", any_of=("m02.user.read",)), scope="function")]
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


async def _rows(
    db: AsyncSession, query: Select[Any], model: type[Person] | type[User], page: PageQuery
) -> tuple[list[dict[str, Any]], int]:
    total = await db.scalar(select(func.count()).select_from(query.subquery()))
    rows = await db.execute(query.order_by(model.created_at, model.id).limit(page.page_size).offset(page.offset))
    return [dict(row) for row in rows.mappings()], total or 0


@router.get("/people", response_model=Page[PersonOut])
async def people(auth: Anyone, page: Paging) -> Page[PersonOut]:
    """Everyone may list people; without `m02.user.read` only themselves and their linked learners."""
    db = auth.ctx.db
    family = await family_of(db, auth.ctx.person_id)
    query = select(*(getattr(Person, key) for key in PersonOut.model_fields))
    if auth.grants.has(READ):
        query = query.where(Person.id.in_(people_at(auth, READ, family)))
    else:
        query = query.where(Person.id.in_(family))
    rows, total = await _rows(db, query, Person, page)
    children = [row["id"] for row in rows if row["is_minor"]]
    open_to = set(family)
    for people in family_people_at(auth, READ_RESTRICTED) if children else ():
        open_to |= set(await db.scalars(select(Person.id).where(Person.id.in_(children), Person.id.in_(people))))
    return Page.of([mask(row, open_to) for row in rows], total, page)


@router.get("/users", response_model=Page[UserOut])
async def users(auth: UserReader, page: Paging) -> Page[UserOut]:
    family = await family_of(auth.ctx.db, auth.ctx.person_id)
    query = select(*(getattr(User, key) for key in UserOut.model_fields))
    query = query.where(User.person_id.in_(people_at(auth, READ, family)))
    rows, total = await _rows(auth.ctx.db, query, User, page)
    return Page.of([UserOut.model_validate(r) for r in rows], total, page)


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


@router.get("/role-assignments", response_model=Page[RoleAssignmentOut])
async def role_assignments(auth: RoleManager, page: Paging) -> Page[RoleAssignmentOut]:
    sql = (
        "SELECT id, tenant_id, user_id, role_id, scope_kind, scope_target_id, academic_year_id, "
        "effective_from, effective_to, granted_by, created_at FROM role_assignments"
    )
    rows, total = await _page(auth.ctx.db, sql, "", {}, page)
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
