"""Dashboards of courses, homework, online tests, the library and early years (NEX-861)."""

from datetime import timedelta
from typing import Any

from sqlalchemy import ColumnElement, and_, any_, func, null, or_, select

from nexus.modules.m01.places import in_places
from nexus.modules.m15.models import ClassGroup
from nexus.modules.m15.places import classes_at, learners_at
from nexus.modules.m28.home_parts import Dashboard, Figure, Found
from nexus.modules.m28.module_core import count
from nexus.modules.m28.viewer import Viewer
from nexus.modules.m30.models import CourseSpace, DiscussionThread
from nexus.modules.m30.service import access
from nexus.modules.m32.models import Assignment, AssignmentSubmission, SubmissionFeedback
from nexus.modules.m33.models import OnlineTest, TestAttempt
from nexus.modules.m37.models import DaySummary, DiaryEntry
from nexus.modules.m39.models import CatalogueRecord, Hold, LibraryCopy, Loan

WEEK = timedelta(days=7)
COURSES, HOMEWORK, TESTS = "/teaching/courses", "/teaching/assignments", "/teaching/tests"
LIBRARY, EARLY = "/teaching/library", "/teaching/early-years"
DESK, DIARY = "m39.circulation.manage", "m37.diary.record"


async def spaces(v: Viewer, manage: str) -> ColumnElement[bool]:
    """Course spaces this person teaches, and with `manage` those at a place of that right (rule of M30)."""
    view = await access(v.auth, manage)
    if not view.manage:
        return and_(CourseSpace.status == "published", CourseSpace.staff_profile_ids.overlap(v.staff_ids))
    classes = select(ClassGroup.id).where(
        ClassGroup.id == any_(CourseSpace.class_group_ids), ClassGroup.id.in_(classes_at(v.auth, manage))
    )
    whole = and_(
        func.cardinality(CourseSpace.class_group_ids) == 0,
        in_places(v.auth, manage, CourseSpace.institution_id, null()),
    )
    return or_(CourseSpace.staff_profile_ids.overlap(v.staff_ids), classes.exists(), whole)


async def _ids(v: Viewer, manage: str) -> Any:
    return select(CourseSpace.id).where(await spaces(v, manage))


async def _courses(v: Viewer, right: str) -> Found:
    return await count(v, CourseSpace.status == "published", await spaces(v, "m30.course.manage"))


async def _courses_draft(v: Viewer, right: str) -> Found:
    return await count(v, CourseSpace.status == "draft", await spaces(v, right))


async def _discussions(v: Viewer, right: str) -> Found:
    thread = DiscussionThread
    here = thread.course_space_id.in_(await _ids(v, "m30.course.manage"))
    return await count(v, thread.last_post_at > v.now - WEEK, here)


async def _homework(v: Viewer) -> list[ColumnElement[bool]]:
    return [
        Assignment.status == "published",
        Assignment.open_at <= v.now,
        Assignment.course_space_id.in_(await _ids(v, "m32.assignment.manage")),
    ]


async def _homework_open(v: Viewer, right: str) -> Found:
    until = func.coalesce(Assignment.late_until, Assignment.due_at)
    return await count(v, *await _homework(v), until >= v.now)


async def _homework_due(v: Viewer, right: str) -> Found:
    return await count(v, *await _homework(v), Assignment.due_at.between(v.now, v.now + WEEK))


async def _homework_to_mark(v: Viewer, right: str) -> Found:
    submission = AssignmentSubmission
    here = select(Assignment.id).where(
        Assignment.status.in_(("published", "closed")),
        Assignment.course_space_id.in_(await _ids(v, "m32.assignment.manage")),
    )
    marked = select(SubmissionFeedback.id).where(SubmissionFeedback.submission_id == submission.id)
    return await count(
        v, submission.status.in_(("submitted", "late")), submission.assignment_id.in_(here), ~marked.exists()
    )


async def _tests(v: Viewer) -> ColumnElement[bool]:
    return and_(
        OnlineTest.status.in_(("scheduled", "open")), OnlineTest.course_space_id.in_(await _ids(v, "m33.test.manage"))
    )


async def _tests_open(v: Viewer, right: str) -> Found:
    return await count(v, await _tests(v), OnlineTest.opens_at <= v.now, OnlineTest.closes_at > v.now)


async def _tests_soon(v: Viewer, right: str) -> Found:
    soon = and_(OnlineTest.opens_at > v.now, OnlineTest.opens_at <= v.now + WEEK)
    return await count(v, await _tests(v), soon)


async def _tests_to_mark(v: Viewer, right: str) -> Found:
    here = select(OnlineTest.id).where(OnlineTest.course_space_id.in_(await _ids(v, right)))
    return await count(v, TestAttempt.status.in_(("submitted", "auto_submitted")), TestAttempt.test_id.in_(here))


def _loans(v: Viewer, right: str) -> list[ColumnElement[bool]]:
    here = in_places(v.auth, right, CatalogueRecord.institution_id, LibraryCopy.campus_id)
    copies = select(LibraryCopy.id).join(CatalogueRecord, CatalogueRecord.id == LibraryCopy.record_id).where(here)
    return [Loan.status.in_(("active", "overdue")), Loan.copy_id.in_(copies)]


async def _loans_out(v: Viewer, right: str) -> Found:
    return await count(v, *_loans(v, right))


async def _loans_overdue(v: Viewer, right: str) -> Found:
    return await count(v, *_loans(v, right), Loan.due_on < v.today)


async def _holds_ready(v: Viewer, right: str) -> Found:
    """A hold names a title, not a copy: it is here when the title has a copy at a place of the right."""
    here = in_places(v.auth, right, CatalogueRecord.institution_id, LibraryCopy.campus_id)
    titles = select(LibraryCopy.record_id).join(CatalogueRecord, CatalogueRecord.id == LibraryCopy.record_id)
    return await count(v, Hold.status == "ready", Hold.record_id.in_(titles.where(here)))


async def _diary_today(v: Viewer, right: str) -> Found:
    children = select(func.count(DiaryEntry.learner_id.distinct())).where(
        DiaryEntry.date == v.today, DiaryEntry.learner_id.in_(learners_at(v.auth, right))
    )
    return Found(int(await v.auth.ctx.db.scalar(children) or 0))


async def _summaries_draft(v: Viewer, right: str) -> Found:
    here = DaySummary.learner_id.in_(learners_at(v.auth, right))
    return await count(v, DaySummary.date == v.today, DaySummary.status == "draft", here)


TEACHING: dict[str, Dashboard] = {
    "M30": Dashboard(
        (
            Figure("coursesPublished", "M30", "m30.course.read", "count", COURSES, _courses),
            Figure("coursesDraft", "M30", "m30.course.manage", "count", COURSES, _courses_draft),
            Figure("discussionsWeek", "M30", "m30.course.read", "count", COURSES, _discussions),
        )
    ),
    "M32": Dashboard(
        (
            Figure("homeworkOpen", "M32", "m32.assignment.read", "count", HOMEWORK, _homework_open),
            Figure("homeworkDue", "M32", "m32.assignment.read", "count", HOMEWORK, _homework_due),
            Figure("homeworkToMark", "M32", "m32.submission.mark", "count", HOMEWORK, _homework_to_mark),
        )
    ),
    "M33": Dashboard(
        (
            Figure("testsOpen", "M33", "m33.test.read", "count", TESTS, _tests_open),
            Figure("testsSoon", "M33", "m33.test.read", "count", TESTS, _tests_soon),
            Figure("testsToMark", "M33", "m33.test.manage", "count", TESTS, _tests_to_mark),
        )
    ),
    "M37": Dashboard(
        (
            Figure("diaryToday", "M37", DIARY, "count", EARLY, _diary_today),
            Figure("summariesDraft", "M37", DIARY, "count", EARLY, _summaries_draft),
        )
    ),
    "M39": Dashboard(
        (
            Figure("loansOut", "M39", DESK, "count", LIBRARY, _loans_out),
            Figure("loansOverdue", "M39", DESK, "count", LIBRARY, _loans_overdue),
            Figure("holdsReady", "M39", DESK, "count", LIBRARY, _holds_ready),
        )
    ),
}
