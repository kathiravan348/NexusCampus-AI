"""Gate records a staff right reaches: by campus, and for a restriction by the learner it protects (NEX-882)."""

from sqlalchemy import ColumnElement, false, or_, select

from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Campus
from nexus.modules.m01.places import campuses_at
from nexus.modules.m15.places import learners_at
from nexus.modules.m47.service import not_found
from nexus.modules.m60.models import GateLogEntry, GateRestriction, VisitorPass


def reaches(
    auth: Authorized, model: type[VisitorPass] | type[GateLogEntry] | type[GateRestriction], *rights: str
) -> ColumnElement[bool]:
    """Rows of `model` at a place of one of `rights`. A person who may not enter is known at every gate."""
    if model is GateRestriction:
        here = (GateRestriction.learner_id.in_(learners_at(auth, right)) for right in rights)
        return or_(false(), GateRestriction.learner_id.is_(None), *here)
    known = GateLogEntry if model is GateLogEntry else VisitorPass
    return known.campus_id.in_(campuses_at(auth, *rights))


async def campus_within(auth: Authorized, campus_id: str, right: str) -> bool:
    if "\x00" in campus_id:
        return False
    return await auth.ctx.db.scalar(campuses_at(auth, right).where(Campus.id == campus_id)) is not None


async def require_campus_at(auth: Authorized, campus_id: str | None, right: str) -> None:
    """`404` for a campus filter outside the reader's places, as for an unknown one."""
    if campus_id is not None and not await campus_within(auth, campus_id, right):
        raise not_found()


async def visitor_pass(auth: Authorized, pass_id: str, right: str) -> VisitorPass:
    if "\x00" in pass_id:
        raise not_found()
    row = await auth.ctx.db.scalar(
        select(VisitorPass).where(VisitorPass.id == pass_id, reaches(auth, VisitorPass, right))
    )
    if row is None:
        raise not_found()
    return row
