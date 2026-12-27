"""Who may hand out which rights, and where (NEX-874, D314).

Three rules, equal to the mock (`handlers/m02Granting.ts`):
- a caller gives a role only at a place where they may manage accounts or roles;
- a caller gives only rights they hold themselves at that place, so nobody can raise anybody, or themselves;
- a caller changes an account or a role only when they manage every place where it is used.
"""

from collections.abc import Iterable
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.errors import ApiError
from nexus.core.permissions import Authorized, Resource

ROLE_MANAGE = "m02.role.manage"
SSO_MANAGE = "m02.sso.manage"
#: `department` has no table yet, so no place can be proved for it.
_PLACE = {
    "group": "SELECT id AS group_id, NULL AS institution_id, NULL AS campus_id, NULL AS class_id "
    "FROM groups WHERE id = :id",
    "institution": "SELECT group_id, id AS institution_id, NULL AS campus_id, NULL AS class_id "
    "FROM institutions WHERE id = :id",
    "campus": "SELECT i.group_id, c.institution_id, c.id AS campus_id, NULL AS class_id "
    "FROM campuses c JOIN institutions i ON i.id = c.institution_id WHERE c.id = :id",
    "class": "SELECT i.group_id, g.institution_id, g.campus_id, g.id AS class_id "
    "FROM class_groups g JOIN institutions i ON i.id = g.institution_id WHERE g.id = :id",
}


def refused(message: str) -> ApiError:
    return ApiError(403, "forbidden", message)


async def place_of(db: AsyncSession, kind: str, target_id: str | None) -> Resource | None:
    """Where a scope lies, with the places around it; `None` when it does not exist in this tenant."""
    sql = _PLACE.get(kind)
    if sql is None:
        return None
    row = (await db.execute(text(sql), {"id": target_id})).mappings().first()
    return Resource(**row) if row else None


async def _covers_everywhere(auth: Authorized, permissions: Iterable[str]) -> bool:
    rows = await auth.ctx.db.execute(text("SELECT id, group_id FROM institutions"))
    places = [Resource(group_id=group_id, institution_id=id_) for id_, group_id in rows.all()]
    return all(auth.grants.allows(code, place) for code in permissions for place in places)


async def _covers(auth: Authorized, permissions: Iterable[str], kind: str, target_id: str | None) -> bool:
    """The caller holds every permission at the place. `own` is no place: holding the permission anywhere is enough."""
    if kind == "own":
        return all(auth.grants.has(code) for code in permissions)
    place = await place_of(auth.ctx.db, kind, target_id)
    if place is None:  # a place that is gone, or a department: only who manages every institution may touch it
        return await _covers_everywhere(auth, permissions)
    return all(auth.grants.allows(code, place) for code in permissions)


async def may_give(auth: Authorized, right: str, permissions: Iterable[str], kind: str, target_id: str | None) -> None:
    """403 unless the caller has `right` and every one of the role's `permissions` at the place."""
    if not await _covers(auth, [right], kind, target_id):
        raise refused("You cannot give a role at this place.")
    if not await _covers(auth, permissions, kind, target_id):
        raise refused("This role has rights that you do not have yourself.")


async def _assigned(db: AsyncSession, column: str, value: str) -> list[Any]:
    """The distinct places of assignments that still count, now or later; a day more than needed, in any time zone."""
    sql = (
        "SELECT DISTINCT scope_kind, scope_target_id FROM role_assignments "  # noqa: S608
        f"WHERE {column} = :v AND (effective_to IS NULL OR effective_to >= CURRENT_DATE - 1)"
    )
    return list((await db.execute(text(sql), {"v": value})).all())


async def manages_account(auth: Authorized, right: str, user_id: str) -> None:
    """403 unless the caller has `right` at every place where the account holds a role."""
    for kind, target_id in await _assigned(auth.ctx.db, "user_id", user_id):
        if not await _covers(auth, [right], kind, target_id):
            raise refused("This account also works at a place you do not manage.")


async def may_define(auth: Authorized, codes: Iterable[str]) -> None:
    """403 when a role would hold a right the caller does not hold anywhere."""
    if not all(auth.grants.has(code) for code in codes):
        raise refused("This role has rights that you do not have yourself.")


async def may_redefine(auth: Authorized, role_id: str, added: Iterable[str]) -> None:
    """A role in use changes at every place it was given: the caller manages them all and holds what is added."""
    added = list(added)
    await may_define(auth, added)
    # An assignment made at the same moment waits for this lock, or this check waits for it.
    await auth.ctx.db.execute(text("SELECT 1 FROM roles WHERE id = :r FOR UPDATE"), {"r": role_id})
    for kind, target_id in await _assigned(auth.ctx.db, "role_id", role_id):
        if not await _covers(auth, [ROLE_MANAGE, *added], kind, target_id):
            raise refused("This role is also used at a place you do not manage.")


async def manages_whole_tenant(auth: Authorized) -> None:
    """A sign-in provider decides who gets in, by email domain, everywhere: it needs the right at every institution."""
    if not await _covers_everywhere(auth, [SSO_MANAGE]):
        raise refused("Single sign-on is set for the whole institution, not for one campus.")
