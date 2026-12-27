"""Exams, report cards, homework, notices, meetings and messages of the Matric school (NEX-897). Today is a Monday."""

from collections import Counter, defaultdict
from datetime import UTC, date, datetime
from typing import Any

import pytest
from pydantic import BaseModel

from nexus.demo import attendance, exam_rows, exams, homework, news, report_cards
from nexus.demo.accounts import parent_of_two
from nexus.demo.calendar import academic_years
from nexus.demo.exams import Exams
from nexus.demo.matric import MATRIC
from nexus.demo.people import Community, build
from nexus.demo.structure import group_id
from nexus.modules.m20.schemas import AssessmentOut, GradingSchemeOut
from nexus.modules.m21.schemas import ExamOut, ExamPaperOut, HallTicketOut, RevaluationRequestOut, SeatAssignmentOut
from nexus.modules.m22.schemas import ReportCardOut
from nexus.modules.m24.schemas import (
    MeetingBookingOut,
    MeetingSlotOut,
    MessageThreadOut,
    NoticeOut,
    ThreadMessageOut,
)
from nexus.modules.m32.schemas import AssignmentOut, AssignmentSubmissionOut, SubmissionFeedbackOut

TODAY = date(2026, 12, 28)
MORNING = attendance.at(TODAY, 8, 0)
YEARS = academic_years(TODAY)
Rows = dict[str, list[dict[str, Any]]]
SHAPES: dict[str, type[BaseModel]] = {
    "grading_schemes": GradingSchemeOut,
    "assessments": AssessmentOut,
    "exams": ExamOut,
    "exam_papers": ExamPaperOut,
    "seat_assignments": SeatAssignmentOut,
    "hall_tickets": HallTicketOut,
    "revaluation_requests": RevaluationRequestOut,
    "report_cards": ReportCardOut,
    "assignments": AssignmentOut,
    "assignment_submissions": AssignmentSubmissionOut,
    "submission_feedback": SubmissionFeedbackOut,
    "notices": NoticeOut,
    "meeting_slots": MeetingSlotOut,
    "meeting_bookings": MeetingBookingOut,
    "message_threads": MessageThreadOut,
    "thread_messages": ThreadMessageOut,
}


@pytest.fixture(scope="module")
def community() -> Community:
    return build(MATRIC, YEARS)


@pytest.fixture(scope="module")
def held(community: Community) -> Exams:
    place = parent_of_two(community)[1].places[-1]
    rolls = attendance.plan(MATRIC, YEARS, community, TODAY, place)
    teacher = community.teaching.leaders[2, place.level.code, place.section]
    return exams.plan(MATRIC, YEARS, community, rolls, TODAY, teacher, place)


@pytest.fixture(scope="module")
def rows(community: Community, held: Exams) -> Rows:
    return dict(
        [
            *exam_rows.tables(MATRIC, community, held, TODAY),
            *report_cards.tables(MATRIC, YEARS, community, held, TODAY),
            *homework.tables(MATRIC, YEARS[-1], community, TODAY),
            *news.tables(MATRIC, YEARS, community, held.held, TODAY),
        ]
    )


@pytest.mark.parametrize("table", SHAPES)
def test_every_row_is_one_the_product_would_show(table: str, rows: Rows) -> None:
    shape, found = SHAPES[table], rows[table]
    assert found and len({row["id"] for row in found}) == len(found)
    for row in found[:: max(1, len(found) // 1500)]:
        whole: dict[str, Any] = dict.fromkeys(shape.model_fields)
        if table == "report_cards":
            row = {**row, "lines": [{**line, "remark": None} for line in row["lines"]]}
        shape.model_validate({**whole, **{key: value for key, value in row.items() if key in whole}})


def test_nothing_has_happened_after_this_morning(rows: Rows) -> None:
    allowed = {("notices", "publish_at"), ("notices", "expires_at"), ("assignments", "due_at")}
    allowed.add(("assignments", "late_until"))
    for table, found in rows.items():
        for column in found[0]:
            times = [row[column] for row in found if isinstance(row[column], datetime)]
            if times and (table, column) not in allowed:
                assert max(times) <= MORNING.astimezone(UTC), (table, column)


def test_six_exams_a_year_weigh_one_hundred_percent(held: Exams) -> None:
    assert sum(exam.weight for exam in MATRIC.exams) == 100
    assert Counter(one.year.index for one in held.held) == {0: 6, 1: 6, 2: 4}
    assert [one.exam.code for one in held.held if one.days[-1] >= TODAY] == ["HLF"]
    for one in held.held:
        assert all(one.year.is_school_day(day) for day in one.days)
        term = one.year.terms[one.exam.term]
        assert term.starts_on <= one.days[0] and one.days[-1] <= term.ends_on


def test_no_class_or_room_has_two_papers_at_once(rows: Rows) -> None:
    for of in ("rooms", "class"):
        taken = [
            (row["date"], row["room_ids"][0] if of == "rooms" else row["subject_offering_id"].rsplit("-", 1)[0])
            for row in rows["exam_papers"]
        ]
        assert len(set(taken)) == len(taken)
    seats = [(row["exam_paper_id"], row["seat_label"]) for row in rows["seat_assignments"]]
    assert len(set(seats)) == len(seats)


def test_the_exam_to_come_is_ready(community: Community, rows: Rows) -> None:
    coming = next(row for row in rows["exams"] if row["status"] == "scheduled")
    papers = {row["id"]: row for row in rows["exam_papers"] if row["exam_id"] == coming["id"]}
    sitting = [one for one in community.learners if one.status == "enrolled" and one.places[-1].level.program != "KG"]
    seated = defaultdict(set)
    for row in rows["seat_assignments"]:
        if row["exam_paper_id"] in papers:
            seated[row["learner_id"]].add(row["exam_paper_id"])
    tickets = {row["learner_id"] for row in rows["hall_tickets"] if row["exam_id"] == coming["id"]}
    assert tickets == set(seated) == {one.id for one in sitting}
    assert min(map(len, seated.values())) >= 5


def test_marks_are_complete_but_for_the_classes_still_marking(community: Community, rows: Rows) -> None:
    size = Counter(row["assessment_id"] for row in rows["mark_entries"])
    classes = {key: len(who) for key, who in exams.on_roll(community).items()}
    by_group = {
        group_id(MATRIC, YEARS[year], level, section): count for (year, level, section), count in classes.items()
    }
    limits = {row["id"]: row["max_marks"] for row in rows["assessments"]}
    states = Counter[str]()
    for row in rows["assessments"]:
        whole = by_group[row["subject_offering_id"].replace("off-", "clg-", 1).rsplit("-", 1)[0]]
        states[row["status"]] += 1
        entered = size[row["id"]]
        assert {"published": entered == whole, "marking": 0 < entered < whole, "draft": not entered}[row["status"]]
    assert 5 <= states["marking"] <= 40
    for row in rows["mark_entries"]:
        assert row["absent"] if row["marks"] is None else 0 <= row["marks"] <= limits[row["assessment_id"]]
    assert 0.02 < sum(row["absent"] for row in rows["mark_entries"]) / len(rows["mark_entries"]) < 0.12


def test_everyone_who_moved_up_passed_and_got_a_card_a_term_and_a_year(community: Community, rows: Rows) -> None:
    cards = Counter((row["academic_year_id"], row["period_id"] is None) for row in rows["report_cards"])
    assert sorted(cards.items()) == [
        (("cal-mat-2024", False), 3 * 1480),
        (("cal-mat-2024", True), 1480),
        (("cal-mat-2025", False), 3 * 1480),
        (("cal-mat-2025", True), 1480),
        (("cal-mat-2026", False), 1480),
    ]
    grades = Counter(line["grade"] for row in rows["report_cards"] for line in row["lines"])
    assert set(grades) == {band["code"] for band in MATRIC.bands}
    assert grades["E"] / grades.total() < 0.08


def test_a_changed_mark_also_stands_in_the_gradebook(rows: Rows) -> None:
    changed = next(row for row in rows["revaluation_requests"] if row["status"] == "changed")
    assessment = changed["exam_paper_id"].replace("exp-", "asm-", 1)
    entry = next(
        row
        for row in rows["mark_entries"]
        if (row["assessment_id"], row["learner_id"]) == (assessment, changed["learner_id"])
    )
    assert entry["marks"] == changed["new_marks"] == changed["old_marks"] + 6


def test_homework_waits_for_the_teacher_and_for_the_learner(rows: Rows) -> None:
    states = Counter(row["status"] for row in rows["assignment_submissions"])
    assert states["returned"] == len(rows["submission_feedback"]) and states["submitted"] > 2000 and states["late"]
    open_ = {row["course_space_id"] for row in rows["assignments"] if row["due_at"] > MORNING}
    assert open_ == {row["id"] for row in rows["course_spaces"]}


def test_the_parent_of_the_demo_has_news_a_meeting_and_messages(community: Community, rows: Rows) -> None:
    parent, child = parent_of_two(community)
    ahead = {row["id"] for row in rows["meeting_slots"] if row["date"] > TODAY}
    mine = [row for row in rows["meeting_bookings"] if row["guardian_person_id"] == parent.id]
    assert [row["learner_id"] for row in mine if row["slot_id"] in ahead].count(child.id) == 1
    assert sum(parent.id in row["participant_person_ids"] for row in rows["message_threads"]) >= 2
    live = [
        row
        for row in rows["notices"]
        if row["status"] == "published" and row["publish_at"] <= MORNING < row["expires_at"]
    ]
    assert len(live) >= 3 and all(row["channels"] == ["in_app"] for row in rows["notices"])
