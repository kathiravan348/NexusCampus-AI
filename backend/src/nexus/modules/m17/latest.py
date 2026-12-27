"""A correction is a new mark: only the last mark of a learner in a session counts (NEX-858)."""

from datetime import date, timedelta

from sqlalchemy import ColumnElement, Select, exists, func, select, true, tuple_
from sqlalchemy.orm import aliased

from nexus.modules.m17.models import AttendanceMark, AttendanceSession

#: The same rule for SQL text in which the mark is called `m`.
LATEST = """NOT EXISTS (SELECT 1 FROM attendance_marks newer WHERE newer.tenant_id = m.tenant_id
        AND newer.session_id = m.session_id AND newer.learner_id = m.learner_id
        AND (newer.marked_at, newer.list_order) > (m.marked_at, m.list_order))"""


def latest_mark() -> ColumnElement[bool]:
    newer = aliased(AttendanceMark)
    return ~exists().where(
        newer.tenant_id == AttendanceMark.tenant_id,
        newer.session_id == AttendanceMark.session_id,
        newer.learner_id == AttendanceMark.learner_id,
        tuple_(newer.marked_at, newer.list_order) > tuple_(AttendanceMark.marked_at, AttendanceMark.list_order),
    ).correlate(AttendanceMark)


HANDED_IN = ("submitted", "locked")
ATTENDED = ("present", "late", "remote")
SCHOOL_DAYS, LOOK_BACK_DAYS = 10, 60


def attended_by_day(today: date, *where: ColumnElement[bool]) -> Select[date, int, int]:
    """Day, marks and marks of who attended, for the last school days with a register that was handed in, newest first.

    The last mark is looked up register by register. `latest_mark` would read every mark of the institution, which
    took 11 s with 5 million of them (NEX-908).
    """
    session, mark = AttendanceSession, AttendanceMark
    handed_in = (
        session.status.in_(HANDED_IN),
        session.date > today - timedelta(days=LOOK_BACK_DAYS),
        session.date <= today,
        *where,
    )
    marked = exists().where(mark.session_id == session.id).correlate(session)
    days = select(session.date).where(*handed_in, marked).distinct().order_by(session.date.desc()).limit(SCHOOL_DAYS)
    last = (
        select(mark.status)
        .where(mark.session_id == session.id)
        .distinct(mark.learner_id)
        .order_by(mark.learner_id, mark.marked_at.desc(), mark.list_order.desc())
        .correlate(session)
        .lateral("last_marks")
    )
    return (
        select(session.date, func.count(), func.count().filter(last.c.status.in_(ATTENDED)))
        .join(last, true())
        .where(*handed_in, session.date.in_(days.correlate(None).scalar_subquery()))
        .group_by(session.date)
        .order_by(session.date.desc())
    )
