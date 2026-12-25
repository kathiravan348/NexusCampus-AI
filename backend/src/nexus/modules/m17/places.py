"""Attendance sessions a staff right reaches (NEX-880)."""

from sqlalchemy import Select, and_, literal, or_, select

from nexus.core.permissions import Authorized
from nexus.modules.m01.places import in_places
from nexus.modules.m15.places import classes_at
from nexus.modules.m17.models import AttendanceSession


def sessions_at(auth: Authorized, permission: str) -> Select[str]:
    """Sessions of the classes the right reaches; one without a class belongs to its whole institution."""
    whole = in_places(auth, permission, AttendanceSession.institution_id, literal(None))
    return select(AttendanceSession.id).where(
        or_(
            AttendanceSession.class_group_id.in_(classes_at(auth, permission)),
            and_(AttendanceSession.class_group_id.is_(None), whole),
        )
    )


async def within(auth: Authorized, session_id: str, permission: str) -> bool:
    found = sessions_at(auth, permission).where(AttendanceSession.id == session_id)
    return await auth.ctx.db.scalar(found) is not None
