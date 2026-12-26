"""The home of a teacher (NEX-854): own lessons, classes, submissions and assessments, never those of a colleague."""

import json
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, delete, text, update
from sqlalchemy.orm import Session

from nexus.modules.m01.models import AcademicCalendar
from nexus.modules.m15.models import ClassGroup, Subject, SubjectOffering
from nexus.modules.m16.models import TimetableSlot
from nexus.modules.m17.models import AttendanceSession
from nexus.modules.m20.models import Assessment
from nexus.modules.m30.models import CourseSpace
from nexus.modules.m32.models import Assignment, AssignmentSubmission, SubmissionFeedback
from tests.db.auth_fixtures import sign_in
from tests.db.m28.test_figures import URL, home_of
from tests.db.m28.test_homes import TEACHER, YEAR, homes, m13_vault
from tests.fake_keycloak import FakeKeycloak

__all__ = ["homes", "m13_vault"]
MINE, OTHER = ["rp-ls-arjun-staff"], ["rp-ls-priya-staff"]
TEN = {"tenant_id": "ten-ls"}


def today() -> date:
    return datetime.now(UTC).astimezone(ZoneInfo("Asia/Kolkata")).date()


@pytest.fixture
def teaching(homes: Engine) -> Iterator[Session]:
    """One subject of the teacher and one of a colleague, each with a slot, an assessment and handed-in work."""
    day, now = today(), datetime.now(UTC)
    with Session(homes) as db:
        year = db.get_one(AcademicCalendar, YEAR)
        kept = (year.starts_on, year.ends_on, year.holidays)
        year.starts_on, year.ends_on, year.holidays = day - timedelta(days=100), day + timedelta(days=100), []
        db.execute(update(ClassGroup).where(ClassGroup.id == "m28-cg").values(campus_id="cmp-ls-main"))
        for code in ("a", "b"):
            db.add(
                Subject(
                    id=f"tf-s{code}",
                    institution_id="ins-ls",
                    code=f"TF{code}",
                    name="S",
                    kind="core",
                    active=True,
                    **TEN,
                )
            )
        db.flush()
        for code, staff in (("a", MINE), ("b", OTHER)):
            offering = {"academic_year_id": YEAR, "class_group_id": "m28-cg", "subject_id": f"tf-s{code}"}
            db.add(SubjectOffering(id=f"tf-o{code}", staff_profile_ids=staff, **offering, **TEN))
            db.flush()
            times = {"start": "09:00", "end": "09:45", "effective_from": day - timedelta(days=9)}
            for n, weekday in ((1, day.isoweekday()), (2, day.isoweekday() % 7 + 1)):
                slot = {"academic_year_id": YEAR, "subject_offering_id": f"tf-o{code}", "weekday": weekday, **times}
                db.add(TimetableSlot(id=f"tf-t{code}{n}", published=True, staff_profile_ids=staff, **slot, **TEN))
            for n, due in ((1, day), (2, day + timedelta(days=7)), (3, day + timedelta(days=8))):
                test = {"name": "T", "kind": "test", "max_marks": 10, "weight_percent": 10, "status": "open"}
                db.add(Assessment(id=f"tf-e{code}{n}", subject_offering_id=f"tf-o{code}", due_on=due, **test, **TEN))
            space: dict[str, Any] = {
                "institution_id": "ins-ls",
                "kind": "course",
                "code": f"TF{code}",
                "self_enrol": False,
            }
            space |= {"title": "C", "class_group_ids": ["m28-cg"], "status": "published"}
            db.add(CourseSpace(id=f"tf-c{code}", staff_profile_ids=staff, academic_year_id=YEAR, **space, **TEN))
            db.flush()
            work: dict[str, Any] = {"title": "W", "instructions": "I", "outcome_ids": [], "submission_kinds": ["text"]}
            work |= {"open_at": now - timedelta(days=5), "due_at": now, "group_work": False}
            work |= {"originality_check": False, "status": "published", "created_by_staff_profile_id": staff[0]}
            db.add(Assignment(id=f"tf-w{code}", course_space_id=f"tf-c{code}", **work, **TEN))
            db.flush()
            for learner in ("m28-a", "m28-b"):
                sent = {
                    "group_learner_ids": [],
                    "attempt": 1,
                    "status": "submitted",
                    "link_url": "https://example.com/work",
                    "files": [],
                }
                sent |= {"submitted_at": now, "client_id": str(uuid4()), "learner_id": learner}
                db.add(AssignmentSubmission(id=f"tf-h{code}-{learner}", assignment_id=f"tf-w{code}", **sent, **TEN))
        db.commit()
        try:
            yield db
        finally:
            db.rollback()
            for table in (SubmissionFeedback, AssignmentSubmission, Assignment, CourseSpace, Assessment, TimetableSlot):
                db.execute(delete(table).where(table.id.like("tf-%")))
            db.execute(delete(SubjectOffering).where(SubjectOffering.id.like("tf-%")))
            db.execute(delete(Subject).where(Subject.id.like("tf-%")))
            year = db.get_one(AcademicCalendar, YEAR)
            year.starts_on, year.ends_on, year.holidays = kept
            db.commit()


def test_only_own_work_counts(client: TestClient, kc: FakeKeycloak, teaching: Session) -> None:
    done = {"status": "submitted", "submitted_at": datetime.now(UTC)}
    teaching.execute(update(AttendanceSession).where(AttendanceSession.id == "m28-old").values(**done))
    teaching.commit()
    sign_in(client, kc, **TEACHER)
    found = home_of(client, "teacher")
    values = {code: row["value"] for code, row in found.items() if "value" in row}
    assert values == {"lessonsToday": 1, "ownAttendance": 0, "toMark": 2, "assessmentsWeek": 2}
    assert found["ownAttendance"]["on"] == str(today() - timedelta(days=14))
    assert found["ownAttendanceDays"]["points"] == [{"on": str(today() - timedelta(days=14)), "value": 0}]
    assert "m28-a" not in json.dumps(client.get(URL).json())

    note = {"submission_id": "tf-ha-m28-a", "marked_by_staff_profile_id": MINE[0], "marked_at": datetime.now(UTC)}
    teaching.add(SubmissionFeedback(id="tf-f", marks=5, **note, **TEN))
    year = teaching.get_one(AcademicCalendar, YEAR)
    year.holidays = [{"date": str(today()), "name": "Holiday"}]
    teaching.commit()
    found = home_of(client, "teacher")
    assert (found["lessonsToday"]["value"], found["toMark"]["value"]) == (0, 1)


def test_drafts_terms_places_and_other_people(client: TestClient, kc: FakeKeycloak, teaching: Session) -> None:
    sign_in(client, kc, **TEACHER)
    year = teaching.get_one(AcademicCalendar, YEAR)
    kept = year.periods
    span = {"kind": "term", "name": "P", "startsOn": str(today()), "endsOn": str(today())}
    try:
        year.periods = [*kept, span | {"id": "tf-now"}, span | {"id": "tf-past", "endsOn": "2020-01-01"}]
        for period, lessons in (("tf-now", 1), ("tf-past", 0)):
            teaching.execute(update(TimetableSlot).where(TimetableSlot.id == "tf-ta1").values(period_id=period))
            teaching.commit()
            assert home_of(client, "teacher")["lessonsToday"]["value"] == lessons, period
    finally:
        year.periods = kept
        teaching.commit()
    teaching.execute(update(TimetableSlot).where(TimetableSlot.id == "tf-ta1").values(period_id=None, published=False))
    # The teacher's right is for one campus: a class that moves away takes its assessments along.
    teaching.execute(update(ClassGroup).where(ClassGroup.id == "m28-cg").values(campus_id=None))
    teaching.commit()
    found = home_of(client, "teacher")
    assert (found["lessonsToday"]["value"], found["assessmentsWeek"]["value"]) == (0, 0)
    assert "ownAttendance" not in found

    teaching.execute(text("UPDATE subject_offerings SET staff_profile_ids = '{}' WHERE id = 'tf-oa'"))
    teaching.execute(text("UPDATE timetable_slots SET staff_profile_ids = '{}' WHERE id LIKE 'tf-ta%'"))
    teaching.execute(text("UPDATE class_groups SET homeroom_staff_profile_id = NULL WHERE id = 'm28-cg'"))
    teaching.commit()
    assert home_of(client, "teacher") == {}
    sign_in(client, kc)
    assert home_of(client, "teacher") == {} and home_of(client, "leader") != {}
