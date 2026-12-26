"""The home of teachers and class teachers (NEX-854): only classes and course spaces with their own name."""

from datetime import date, timedelta

from sqlalchemy import func, literal, or_, select, type_coerce
from sqlalchemy.dialects.postgresql import JSONB

from nexus.modules.m01.models import AcademicCalendar
from nexus.modules.m15.models import ClassGroup, SubjectOffering
from nexus.modules.m15.places import offerings_at
from nexus.modules.m16.models import TimetableSlot
from nexus.modules.m20.models import Assessment
from nexus.modules.m28.attention import own_sessions
from nexus.modules.m28.home_leader import ATTENDANCE_READ, attendance, attendance_days
from nexus.modules.m28.home_parts import Figure, Found, Home, Series
from nexus.modules.m28.viewer import Viewer
from nexus.modules.m30.models import CourseSpace
from nexus.modules.m32.models import Assignment, AssignmentSubmission, SubmissionFeedback

#: Assessments due from today to this many days ahead.
AHEAD_DAYS = 7


async def _fits(v: Viewer) -> bool:
    """Staff who teach a subject, lead a class or stand in the published timetable."""
    if v.leader or not v.staff_ids:
        return False
    teaches = select(literal(1)).where(
        or_(
            select(SubjectOffering.id).where(SubjectOffering.staff_profile_ids.overlap(v.staff_ids)).exists(),
            select(ClassGroup.id).where(ClassGroup.homeroom_staff_profile_id.in_(v.staff_ids)).exists(),
            select(TimetableSlot.id)
            .where(TimetableSlot.published, TimetableSlot.staff_profile_ids.overlap(v.staff_ids))
            .exists(),
        )
    )
    return await v.auth.ctx.db.scalar(teaches) is not None


async def _lessons_today(v: Viewer, right: str) -> Found:
    """Own published slots of today: a school day, within the slot's dates and its term."""
    slot, year = TimetableSlot, AcademicCalendar
    today = v.today.isoformat()
    period = func.jsonb_array_elements(year.periods).table_valued("value").alias("period")
    value = type_coerce(period.c.value, JSONB)
    in_term = (
        select(literal(1))
        .select_from(period)
        .where(value["id"].astext == slot.period_id, value["startsOn"].astext <= today, value["endsOn"].astext >= today)
        .correlate(slot, year)
        .exists()
    )
    lessons = (
        select(func.count())
        .select_from(slot)
        .join(year, year.id == slot.academic_year_id)
        .where(
            slot.published,
            slot.staff_profile_ids.overlap(v.staff_ids),
            slot.weekday == v.today.isoweekday(),
            slot.effective_from <= v.today,
            or_(slot.effective_to.is_(None), slot.effective_to >= v.today),
            year.starts_on <= v.today,
            year.ends_on >= v.today,
            ~year.holidays.contains([{"date": today}]),
            or_(slot.period_id.is_(None), in_term),
        )
    )
    return Found(int(await v.auth.ctx.db.scalar(lessons) or 0))


async def _own_attendance(v: Viewer, right: str) -> Found | None:
    return await attendance(v, right, own_sessions(v.staff_ids))


async def _own_days(v: Viewer, right: str) -> list[tuple[date, float]]:
    return await attendance_days(v, right, own_sessions(v.staff_ids))


async def _to_mark(v: Viewer, right: str) -> Found:
    """Handed in for an assignment of an own course space, without any feedback yet."""
    submission = AssignmentSubmission
    marked = select(SubmissionFeedback.submission_id).where(SubmissionFeedback.submission_id == submission.id)
    waiting = (
        select(func.count())
        .select_from(submission)
        .join(Assignment, Assignment.id == submission.assignment_id)
        .join(CourseSpace, CourseSpace.id == Assignment.course_space_id)
        .where(
            submission.status.in_(("submitted", "late")),
            Assignment.status.in_(("published", "closed")),
            CourseSpace.status == "published",
            CourseSpace.staff_profile_ids.overlap(v.staff_ids),
            ~marked.exists(),
        )
    )
    return Found(int(await v.auth.ctx.db.scalar(waiting) or 0))


async def _assessments_week(v: Viewer, right: str) -> Found:
    own = offerings_at(v.auth, right).where(SubjectOffering.staff_profile_ids.overlap(v.staff_ids))
    due = select(func.count()).where(
        Assessment.status.in_(("open", "marking")),
        Assessment.due_on >= v.today,
        Assessment.due_on <= v.today + timedelta(days=AHEAD_DAYS),
        Assessment.subject_offering_id.in_(own),
    )
    return Found(int(await v.auth.ctx.db.scalar(due) or 0))


TEACHER = Home(
    "teacher",
    _fits,
    (
        Figure("lessonsToday", "M16", "m16.timetable.read", "count", "/timetable", _lessons_today),
        Figure("ownAttendance", "M17", ATTENDANCE_READ, "percent", "/attendance", _own_attendance),
        Figure("toMark", "M32", "m32.submission.mark", "count", "/teaching/assignments", _to_mark),
        Figure("assessmentsWeek", "M20", "m20.marks.enter", "count", "/gradebook", _assessments_week),
    ),
    (Series("ownAttendanceDays", "M17", ATTENDANCE_READ, "percent", _own_days),),
)
