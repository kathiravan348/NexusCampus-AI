"""The event of a complete roll call (`m17.roll.marked`, D292)."""

from sqlalchemy import select, text

from nexus.core.events import emit_event
from nexus.core.permissions import Authorized
from nexus.modules.m17.models import AttendanceMark, AttendanceSession
from nexus.modules.m17.schemas import AttendanceMarkOut


async def roll_marked(auth: Authorized, session: AttendanceSession, roster: set[str], mark: AttendanceMarkOut) -> None:
    """Says once that a roll is complete: when the last learner without a mark gets one. Ids only, no mark."""
    db = auth.ctx.db
    # Two last marks at the same moment wait for each other here, so one of them sees the full roll.
    await db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:s, 17))"), {"s": session.id})
    others = set(
        await db.scalars(
            select(AttendanceMark.learner_id).where(
                AttendanceMark.session_id == session.id, AttendanceMark.id != mark.id
            )
        )
    )
    if mark.learner_id in others or not roster <= others | {mark.learner_id}:
        return
    await emit_event(
        db,
        auth.ctx.tenant,
        event_type="m17.roll.marked",
        actor_id=auth.ctx.user_id,
        correlation_id=session.id,
        payload={"attendanceSessionId": session.id, "classGroupId": session.class_group_id},
    )
