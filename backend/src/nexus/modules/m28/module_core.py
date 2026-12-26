"""Dashboards of admissions, learners, attendance, fees, marks and exams (NEX-860)."""

from datetime import timedelta
from typing import Any

from sqlalchemy import ColumnElement, func, or_, select

from nexus.modules.m12.models import AdmissionOffer, Enquiry
from nexus.modules.m12.places import applications_at, enquiries_at
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m15.places import learners_at, offerings_at
from nexus.modules.m17.models import AttendanceSession
from nexus.modules.m17.places import sessions_at
from nexus.modules.m20.models import Assessment
from nexus.modules.m21.models import ExamPaper, SeatAssignment
from nexus.modules.m28.attention import REGISTER_DAYS
from nexus.modules.m28.home_leader import (
    APPLICATIONS,
    ATTENDANCE,
    ATTENDANCE_DAYS,
    ATTENDANCE_READ,
    FEES_MONTH,
    FEES_MONTHS,
    FEES_OVERDUE,
    months_back,
)
from nexus.modules.m28.home_office import FEES_TODAY, FEES_WEEK
from nexus.modules.m28.home_parts import Dashboard, Figure, Found
from nexus.modules.m28.viewer import Viewer

WEEK_DAYS, EXAM_DAYS = 7, 14
ADMISSIONS_READ, LEARNERS_READ = "m12.admissions.read", "m13.learner.read"
MARKS_READ, EXAMS_READ = "m20.marks.read", "m21.exams.read"


async def count(v: Viewer, *where: ColumnElement[bool]) -> Found:
    """How many rows of one table match."""
    query: Any = select(func.count()).where(*where)
    return Found(int(await v.auth.ctx.db.scalar(query) or 0))


async def _enquiries(v: Viewer, right: str) -> Found:
    open_ = Enquiry.status.in_(("new", "contacted", "visit_booked"))
    return await count(v, open_, Enquiry.id.in_(enquiries_at(v.auth, right)))


async def _offers(v: Viewer, right: str) -> Found:
    offer = AdmissionOffer
    reach = offer.application_id.in_(applications_at(v.auth, right))
    return await count(v, offer.status == "open", offer.expires_on >= v.today, reach)


def _here(v: Viewer, right: str) -> list[ColumnElement[bool]]:
    return [Learner.status.in_(("enrolled", "on_leave")), Learner.id.in_(learners_at(v.auth, right))]


async def _learners(v: Viewer, right: str) -> Found:
    return await count(v, *_here(v, right))


async def _learners_new(v: Viewer, right: str) -> Found:
    joined = Learner.admission_date.between(months_back(v.today, 0), v.today)
    return await count(v, *_here(v, right), joined)


async def _learners_no_class(v: Viewer, right: str) -> Found:
    row = Enrolment
    current = or_(row.effective_to.is_(None), row.effective_to >= v.today)
    in_class = select(row.id).where(row.learner_id == Learner.id, row.status == "active", current)
    return await count(v, *_here(v, right), ~in_class.exists())


async def _registers_open(v: Viewer, right: str) -> Found:
    session = AttendanceSession
    lately = session.date.between(v.today - timedelta(days=REGISTER_DAYS), v.today)
    return await count(v, session.status == "open", lately, session.id.in_(sessions_at(v.auth, right)))


def _assessments(v: Viewer, right: str) -> list[ColumnElement[bool]]:
    reach = Assessment.subject_offering_id.in_(offerings_at(v.auth, right))
    return [Assessment.status.in_(("open", "marking")), reach]


async def _assessments_due(v: Viewer, right: str) -> Found:
    soon = Assessment.due_on.between(v.today, v.today + timedelta(days=WEEK_DAYS))
    return await count(v, *_assessments(v, right), soon)


async def _marks_waiting(v: Viewer, right: str) -> Found:
    return await count(v, *_assessments(v, right), Assessment.due_on < v.today)


def _papers(v: Viewer, right: str) -> list[ColumnElement[bool]]:
    reach = ExamPaper.subject_offering_id.in_(offerings_at(v.auth, right))
    return [ExamPaper.date.between(v.today, v.today + timedelta(days=EXAM_DAYS)), reach]


async def _papers_soon(v: Viewer, right: str) -> Found:
    return await count(v, *_papers(v, right))


async def _papers_no_seats(v: Viewer, right: str) -> Found:
    seats = select(SeatAssignment.id).where(SeatAssignment.exam_paper_id == ExamPaper.id)
    return await count(v, *_papers(v, right), ~seats.exists())


CORE: dict[str, Dashboard] = {
    "M12": Dashboard(
        (
            APPLICATIONS,
            Figure("enquiriesOpen", "M12", ADMISSIONS_READ, "count", "/admissions", _enquiries),
            Figure("offersOpen", "M12", ADMISSIONS_READ, "count", "/admissions", _offers),
        )
    ),
    "M13": Dashboard(
        (
            Figure("learnersEnrolled", "M13", LEARNERS_READ, "count", "/learners", _learners),
            Figure("learnersNew", "M13", LEARNERS_READ, "count", "/learners", _learners_new),
            Figure("learnersNoClass", "M13", LEARNERS_READ, "count", "/learners", _learners_no_class),
        )
    ),
    "M17": Dashboard(
        (ATTENDANCE, Figure("registersOpen", "M17", ATTENDANCE_READ, "count", "/attendance", _registers_open)),
        (ATTENDANCE_DAYS,),
    ),
    "M18": Dashboard((FEES_TODAY, FEES_MONTH, FEES_OVERDUE, FEES_WEEK), (FEES_MONTHS,)),
    "M20": Dashboard(
        (
            Figure("assessmentsDue", "M20", MARKS_READ, "count", "/gradebook", _assessments_due),
            Figure("marksWaiting", "M20", MARKS_READ, "count", "/gradebook", _marks_waiting),
        )
    ),
    "M21": Dashboard(
        (
            Figure("papersSoon", "M21", EXAMS_READ, "count", "/exams", _papers_soon),
            Figure("papersNoSeats", "M21", EXAMS_READ, "count", "/exams", _papers_no_seats),
        )
    ),
}
