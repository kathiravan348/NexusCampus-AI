"""The timetable, two years of roll calls, leave and cover of the Matric school (NEX-895). Today is a Monday."""

from collections import Counter, defaultdict
from datetime import date, timedelta
from typing import Any

import pytest

from nexus.demo import attendance, cover, timetable
from nexus.demo.accounts import parent_of_two
from nexus.demo.calendar import academic_years
from nexus.demo.matric import MATRIC
from nexus.demo.people import Community, build
from nexus.demo.staff_leave import StaffLeave
from nexus.demo.week import colour

TODAY = date(2026, 12, 28)
YEARS = academic_years(TODAY)
Rows = dict[str, list[dict[str, Any]]]


@pytest.fixture(scope="module")
def community() -> Community:
    return build(MATRIC, YEARS)


@pytest.fixture(scope="module")
def plan(community: Community) -> list[timetable.Slot]:
    return timetable.slots(MATRIC, YEARS, community.teaching)


@pytest.fixture(scope="module")
def rolls(community: Community) -> attendance.Rolls:
    return attendance.plan(MATRIC, YEARS, community, TODAY, parent_of_two(community)[1].places[-1])


@pytest.fixture(scope="module")
def office(community: Community, plan: list[timetable.Slot]) -> StaffLeave:
    place = parent_of_two(community)[1].places[-1]
    teacher = community.teaching.leaders[2, place.level.code, place.section]
    return StaffLeave(MATRIC, YEARS, community.staff, plan, TODAY, teacher)


@pytest.fixture(scope="module")
def covers(community: Community, plan: list[timetable.Slot], office: StaffLeave) -> Rows:
    return dict(cover.tables(MATRIC, YEARS, community, plan, office, TODAY))


def test_lines_that_meet_get_different_colours() -> None:
    lines = [(f"c{n % 5}", f"t{n * n % 7}") for n in range(60)]
    most = max(Counter(end for line in lines for end in line).values())
    found = colour(lines, most)
    for side in (0, 1):
        assert len({(line[side], one) for line, one in zip(lines, found, strict=True)}) == len(lines)


def test_nobody_and_no_room_is_needed_twice(plan: list[timetable.Slot]) -> None:
    for of in (
        lambda x: (x.taught.level.code, x.taught.section),
        lambda x: x.taught.teacher,
        lambda x: x.room,
    ):
        assert len({(x.taught.year, x.weekday, x.start, of(x)) for x in plan}) == len(plan)
    assert len({slot.id for slot in plan}) == len(plan)


def test_every_lesson_has_its_place_in_the_week(community: Community, plan: list[timetable.Slot]) -> None:
    placed = Counter((x.taught.year, x.taught.level.code, x.taught.section, x.taught.lesson.subject) for x in plan)
    for one in community.teaching.lessons:
        assert placed[one.year, one.level.code, one.section, one.lesson.subject] == one.lesson.periods
    days = Counter(
        (x.taught.year, x.taught.level.code, x.taught.section, x.taught.lesson.subject, x.weekday) for x in plan
    )
    assert max(days.values()) <= 3
    assert not any(x.weekday == 6 for x in plan if x.taught.level.program == "KG")


def test_rolls_are_called_on_school_days_and_a_few_wait_today(rolls: attendance.Rolls) -> None:
    ids = {row["id"] for row in rolls.sessions}
    assert len(ids) == len(rolls.sessions)
    assert all(any(year.is_school_day(row["date"]) for year in YEARS) for row in rolls.sessions)
    assert min(row["date"] for row in rolls.sessions) < TODAY - timedelta(700)
    today = [row for row in rolls.sessions if row["date"] == TODAY]
    assert len(today) in (38, 39)
    assert {row["session_id"] for row in rolls.exceptions} <= ids
    keys = {(row["session_id"], row["learner_id"]) for row in rolls.exceptions}
    assert len(keys) == len(rolls.exceptions)


def test_about_six_in_a_hundred_learners_come_too_rarely(community: Community, rolls: attendance.Rolls) -> None:
    days = Counter(row["class_group_id"] for row in rolls.sessions)
    missed = Counter(row["learner_id"] for row in rolls.exceptions if row["status"] in ("absent", "on_leave"))
    here = [one for one in community.learners if one.status == "enrolled"]

    def possible(one: Any) -> int:
        return sum(
            days[f"clg-mat-{YEARS[p.year].starts_on.year}-{p.level.code}{p.section}".lower()] for p in one.places
        )

    rarely = sum(missed[one.id] / possible(one) > 0.25 for one in here)
    assert 0.03 < rarely / len(here) < 0.09


def test_leave_of_a_learner_is_asked_by_a_guardian_and_some_waits(
    community: Community, rolls: attendance.Rolls
) -> None:
    guardians = {child_id(one): {adult.id for adult in one.home.guardians} for one in community.learners}
    assert all(row["requested_by_person_id"] in guardians[row["learner_id"]] for row in rolls.leave)
    waiting = [row for row in rolls.leave if row["status"] == "pending"]
    assert 5 <= len(waiting) <= 60 and all(row["from"] > TODAY for row in waiting)
    assert all((row["decided_at"] is None) == (row["status"] == "pending") for row in rolls.leave)


def child_id(one: Any) -> str:
    return str(one.id)


def test_nobody_takes_more_leave_than_they_have(office: StaffLeave) -> None:
    assert all(row["available"] >= 0 for row in office.balances())
    assert 900 < len(office.leave) < 1600
    days = [(one.staff.id, day) for one in office.leave if one.row["status"] == "approved" for day in one.days]
    assert len(days) == len(set(days))


def test_cover_is_taken_by_teachers_who_are_free(plan: list[timetable.Slot], office: StaffLeave, covers: Rows) -> None:
    slot_of, day_of = {slot.id: slot for slot in plan}, {row["id"]: row["date"] for row in covers["cover_requests"]}
    busy = defaultdict(set)
    for slot in plan:
        busy[slot.taught.teacher].add((slot.taught.year, slot.weekday, slot.start))
    seen = set()
    for row in covers["cover_assignments"]:
        slot, day, who = (
            slot_of[row["timetable_slot_id"]],
            day_of[row["cover_request_id"]],
            row["cover_staff_profile_id"],
        )
        assert (slot.taught.year, slot.weekday, slot.start) not in busy[who]
        assert who not in office.away[day]
        key = (day, slot.start, who)
        assert key not in seen
        seen.add(key)


def test_today_shows_every_state_of_cover(office: StaffLeave, covers: Rows) -> None:
    today = Counter(row["status"] for row in covers["cover_requests"] if row["date"] == TODAY)
    assert today == {"covered": 2, "partly_covered": 1, "open": 1}
    assert office.demo_teacher not in office.away[TODAY]
    open_ = {row["id"] for row in covers["cover_requests"] if row["date"] == TODAY and row["status"] == "open"}
    waiting = [row for row in covers["cover_proposals"] if row["cover_request_id"] in open_]
    assert waiting and {row["decision"] for row in waiting} == {"pending"}


def test_on_a_sunday_nothing_is_open(community: Community, plan: list[timetable.Slot]) -> None:
    sunday = date(2026, 12, 27)
    years = academic_years(sunday)
    rolls = attendance.plan(MATRIC, years, community, sunday, community.learners[-1].places[-1])
    office = StaffLeave(MATRIC, years, community.staff, plan, sunday, community.staff[5].id)
    assert not any(row["date"] == sunday for row in rolls.sessions)
    assert not office.away[sunday]
