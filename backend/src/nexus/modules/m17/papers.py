"""Monthly attendance papers (NEX-805): register, learner card and shortage list from closed sessions only.

A learner counts in a session only while enrolled in the class that day. The latest mark wins. Notes are never read.
"""

from calendar import monthrange
from datetime import date

from sqlalchemy import func, or_, select

from nexus.core.permissions import Authorized
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.models import Person
from nexus.modules.m02.service import audit
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m15.models import ClassGroup
from nexus.modules.m15.writes import conflict
from nexus.modules.m16.models import TimetableSlot
from nexus.modules.m17.models import AttendanceMark, AttendanceSession
from nexus.modules.m17.schemas import PaperIn, PaperOut, PaperRowOut, PaperSessionOut
from nexus.modules.m17.service import READ, _natural, active_staff, not_found

ATTENDED = ("present", "late", "remote")
NAMES = "m13.learner.read"
MAX_SESSIONS, MAX_LEARNERS = 400, 300


async def paper(auth: Authorized, data: PaperIn) -> PaperOut:
    db = auth.ctx.db
    await active_staff(auth)
    group = await db.get(ClassGroup, data.class_group_id)
    if group is None:
        raise not_found()
    for right in (READ, NAMES):
        if not await allowed_at(auth, right, group.institution_id, group.campus_id):
            raise not_found()
    year, month = map(int, data.month.split("-"))
    first, last = date(year, month, 1), date(year, month, monthrange(year, month)[1])
    wanted = (
        AttendanceSession.class_group_id == group.id,
        AttendanceSession.mode == data.mode,
        AttendanceSession.date.between(first, last),
    )
    open_sessions = await db.scalar(
        select(func.count()).select_from(AttendanceSession).where(*wanted, AttendanceSession.status == "open")
    )
    sessions = (
        await db.execute(
            select(AttendanceSession.id, AttendanceSession.date, TimetableSlot.start)
            .outerjoin(TimetableSlot, TimetableSlot.id == AttendanceSession.timetable_slot_id)
            .where(*wanted, AttendanceSession.status != "open")
            .order_by(AttendanceSession.date, TimetableSlot.start, AttendanceSession.id)
            .limit(MAX_SESSIONS + 1)
        )
    ).all()
    placements = (
        select(
            Enrolment.learner_id,
            Enrolment.roll_number,
            Enrolment.effective_from,
            Enrolment.effective_to,
            Learner.learner_number,
            func.coalesce(Person.preferred_name, Person.legal_name).label("name"),
        )
        .join(Learner, Learner.id == Enrolment.learner_id)
        .join(Person, Person.id == Learner.person_id)
        .where(
            Enrolment.class_group_id == group.id,
            Enrolment.effective_from <= last,
            or_(Enrolment.effective_to.is_(None), Enrolment.effective_to >= first),
        )
        .order_by(Enrolment.effective_from, Enrolment.id)
    )
    if data.learner_id is not None:
        placements = placements.where(Enrolment.learner_id == data.learner_id)
    enrolled = (await db.execute(placements)).all()
    learners = {row.learner_id: row for row in enrolled}  # the last placement gives the roll number
    if data.learner_id is not None and not learners:
        raise not_found()
    if len(sessions) > MAX_SESSIONS or len(learners) > MAX_LEARNERS:
        raise conflict("month", "Too much for one paper")
    marks = {
        (row.session_id, row.learner_id): row.status
        for row in await db.execute(
            select(AttendanceMark.session_id, AttendanceMark.learner_id, AttendanceMark.status)
            .where(
                AttendanceMark.session_id.in_([row.id for row in sessions]),
                AttendanceMark.learner_id.in_(list(learners)),
            )
            .order_by(AttendanceMark.marked_at, AttendanceMark.list_order)
        )
    }

    def on_roll(learner_id: str, day: date) -> bool:
        return any(
            row.learner_id == learner_id
            and row.effective_from <= day
            and (row.effective_to is None or row.effective_to >= day)
            for row in enrolled
        )

    rows = []
    for learner in learners.values():
        statuses = [
            marks.get((s.id, learner.learner_id)) if on_roll(learner.learner_id, s.date) else None for s in sessions
        ]
        attended = sum(status in ATTENDED for status in statuses)
        counted = sum(status is not None for status in statuses)
        if data.threshold is not None and attended * 100 >= data.threshold * counted:
            continue
        rows.append(
            PaperRowOut(
                learner_id=learner.learner_id,
                name=learner.name,
                learner_number=learner.learner_number,
                roll_number=learner.roll_number,
                statuses=statuses,
                attended=attended,
                counted=counted,
            )
        )
    rows.sort(key=lambda row: (row.roll_number is None, _natural(row.roll_number or ""), row.learner_id))
    done = "printed" if data.output == "print" else "exported"
    fields = ["kind", "month", "mode", *(["learnerId"] if data.learner_id else [])]
    await audit(auth, f"m17.attendancePaper.{done}", "classGroup", group.id, fields)
    return PaperOut(
        class_name=group.name,
        open_sessions=open_sessions or 0,
        sessions=[PaperSessionOut(id=s.id, date=s.date, start=s.start) for s in sessions],
        rows=rows,
    )
