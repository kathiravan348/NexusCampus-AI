"""M90 governance lookups and visibility on top of the active tenant's RLS context (NEX-453)."""

from sqlalchemy import Select, select

from nexus.core.permissions import Authorized
from nexus.modules.m47.service import not_found
from nexus.modules.m90.models import GovernanceBody, GovernanceMeeting, GovernanceMinutes

GOVERNANCE_READ = "m90.governance.read"
GOVERNANCE_MANAGE = "m90.governance.manage"


def can_manage(auth: Authorized) -> bool:
    return auth.grants.has(GOVERNANCE_MANAGE)


def visible_minutes(auth: Authorized) -> Select[GovernanceMinutes]:
    """Readers see approved minutes only; managers also see drafts (the mock's `visibleMinutes`)."""
    statement = select(GovernanceMinutes)
    if not can_manage(auth):
        statement = statement.where(GovernanceMinutes.status == "approved")
    return statement


async def body(auth: Authorized, body_id: str) -> GovernanceBody:
    row = await auth.ctx.db.scalar(select(GovernanceBody).where(GovernanceBody.id == body_id))
    if row is None:
        raise not_found()
    return row


async def meeting(auth: Authorized, meeting_id: str) -> GovernanceMeeting:
    row = await auth.ctx.db.scalar(select(GovernanceMeeting).where(GovernanceMeeting.id == meeting_id))
    if row is None:
        raise not_found()
    return row


async def minutes(auth: Authorized, minutes_id: str, *, visible: bool = True) -> GovernanceMinutes:
    statement = visible_minutes(auth) if visible else select(GovernanceMinutes)
    row = await auth.ctx.db.scalar(statement.where(GovernanceMinutes.id == minutes_id))
    if row is None:
        raise not_found()
    return row
