"""A correction is a new mark: only the last mark of a learner in a session counts (NEX-858)."""

from sqlalchemy import ColumnElement, exists, tuple_
from sqlalchemy.orm import aliased

from nexus.modules.m17.models import AttendanceMark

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
