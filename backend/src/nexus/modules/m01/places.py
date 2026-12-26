"""Where a permission holds: checks of an institution or campus against the caller's scopes."""

from typing import Any

from sqlalchemy import ColumnElement, Select, false, or_, select

from nexus.core.permissions import Authorized, Resource
from nexus.modules.m01.models import Campus, Institution


async def allowed_at(auth: Authorized, permission: str, institution_id: str, campus_id: str | None) -> bool:
    """The caller holds `permission` at this institution, or at this campus of it."""
    group = await auth.ctx.db.execute(select(Institution.group_id).where(Institution.id == institution_id))
    row = group.first()
    return row is not None and auth.grants.allows(
        permission, Resource(group_id=row.group_id, institution_id=institution_id, campus_id=campus_id)
    )


def in_places(auth: Authorized, permission: str, institution_id: Any, campus_id: Any) -> ColumnElement[bool]:
    """The same rule as `allowed_at` for the rows of a list: their institution and campus columns."""
    scopes = auth.grants.scopes(permission)
    within = {kind: [s.target_id for s in scopes if s.kind == kind] for kind in ("group", "institution", "campus")}
    return or_(
        false(),
        institution_id.in_(select(Institution.id).where(Institution.group_id.in_(within["group"]))),
        institution_id.in_(within["institution"]),
        campus_id.in_(within["campus"]),
    )


def campuses_at(auth: Authorized, *permissions: str) -> Select[str]:
    """The campuses at a place of one of `permissions`, for rows that only know their campus (NEX-882)."""
    here = (in_places(auth, permission, Campus.institution_id, Campus.id) for permission in permissions)
    return select(Campus.id).where(or_(false(), *here))
