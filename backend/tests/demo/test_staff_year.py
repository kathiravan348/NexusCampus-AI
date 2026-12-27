"""Hiring, hours, pay and reviews of the Matric staff (NEX-910): they agree with each other, day by day."""

from collections import Counter, defaultdict
from datetime import date, timedelta
from typing import Any

import pytest

from nexus.demo import appraisal, hiring, timetable
from nexus.demo.accounts import choose
from nexus.demo.calendar import academic_years
from nexus.demo.matric import MATRIC
from nexus.demo.payroll import Payroll
from nexus.demo.people import Community, build
from nexus.demo.roles import OWN_ROLES
from nexus.demo.rows import tables
from nexus.demo.staff_clock import StaffClock
from nexus.demo.staff_leave import StaffLeave

TODAY = date(2026, 12, 28)
YEARS = academic_years(TODAY)
Rows = dict[str, list[dict[str, Any]]]


@pytest.fixture(scope="module")
def community() -> Community:
    return build(MATRIC, YEARS)


@pytest.fixture(scope="module")
def office(community: Community) -> StaffLeave:
    plan = timetable.slots(MATRIC, YEARS, community.teaching)
    return StaffLeave(MATRIC, YEARS, community.staff, plan, TODAY, community.staff[5].id, community.former)


@pytest.fixture(scope="module")
def clock(community: Community, office: StaffLeave) -> StaffClock:
    demo = frozenset(one.person_id for one in choose(MATRIC, YEARS, community))
    return StaffClock(MATRIC, YEARS, community, office, TODAY, demo)


@pytest.fixture(scope="module")
def pay(community: Community, clock: StaffClock) -> Rows:
    return dict(Payroll(MATRIC, YEARS, community, clock, TODAY).tables())


def test_a_post_that_changed_hands_is_never_held_twice(community: Community) -> None:
    assert len(community.former) == len(community.before) == len(MATRIC.staff_plan.handovers)
    for new in community.staff:
        if old := community.before.get(new.id):
            assert old.left_on and old.left_on < new.started_on and (old.job, old.expert) == (new.job, new.expert)
            assert new.adult.born and (new.started_on - new.adult.born).days > 22 * 365
    for year in YEARS:
        here = {s.id for s in community.everyone if s.is_here(year.starts_on)}
        assert {one.teacher for one in community.teaching.lessons if one.year == year.index} <= here


def test_records_of_those_who_left_are_closed(community: Community) -> None:
    rows = dict(tables(MATRIC, YEARS, community, TODAY))
    states = Counter(row["status"] for row in rows["staff_employments"])
    assert states == {"active": 109, "left": 12, "on_notice": 1}
    assert {row["code"] for row in rows["positions"] if row["status"] == "open"} == {"OFFICE", "PGT"}
    closed = {row["id"] for row in rows["role_profiles"] if row["kind"] == "staff" and row["status"] == "inactive"}
    assert closed == {one.id for one in community.former}


def test_a_day_at_work_fits_the_leave_and_the_time_of_employment(
    community: Community, office: StaffLeave, clock: StaffClock
) -> None:
    member = {one.id: one for one in community.everyone}
    assert len({(row["staff_profile_id"], row["date"]) for row in clock.days}) == len(clock.days)
    for row in clock.days:
        assert member[row["staff_profile_id"]].is_here(row["date"])
        away = row["staff_profile_id"] in office.away[row["date"]]
        assert (row["status"] in ("on_leave", "half_day")) == away
        assert 0 <= row["worked_minutes"] <= 720 and (row["late_minutes"] > 0) == (row["status"] == "late")
        assert row["first_in_at"] is None or row["last_out_at"] is None or row["last_out_at"] > row["first_in_at"]
    share = Counter(row["status"] for row in clock.days)
    assert 0.02 < share["late"] / len(clock.days) < 0.05 and share["absent"] > 50
    assert all(row["last_out_at"] is None for row in clock.days if row["date"] == TODAY)
    assert min(row["at"].date() for row in clock.taps) > TODAY - timedelta(60)


def test_every_payslip_adds_up_and_pays_the_days_at_work(community: Community, clock: StaffClock, pay: Rows) -> None:
    of_run = defaultdict(list)
    for slip in pay["payslips"]:
        of_run[slip["pay_run_id"]].append(slip)
        sums = Counter[str]()
        for line in slip["lines"]:
            sums[line["kind"]] += line["amount"]
        assert (sums["earning"], sums["deduction"]) == (slip["gross"], slip["deductions"])
        assert slip["net"] == slip["gross"] - slip["deductions"] > 0
    assert sum(slip["loss_of_pay_days"] for slip in pay["payslips"]) == sum(clock.absent.values()) > 0
    assert len(pay["pay_runs"]) == 25
    for run in pay["pay_runs"]:
        slips = of_run[run["id"]]
        here = [s for s in community.everyone if s.is_here(run["period_start"]) or s.is_here(run["period_end"])]
        assert run["staff_count"] == len(slips) == len({one.id for one in here})
        assert run["net_total"] == sum(slip["net"] for slip in slips)
    last = pay["pay_runs"][-1]
    assert (last["status"], last["approved_at"]) == ("calculated", None)
    assert all(slip["published_at"] is None for slip in of_run[last["id"]])
    assert Counter(flag["resolution"] for flag in pay["payroll_anomaly_flags"])["open"] == 2


def test_pay_of_a_month_that_has_just_begun_is_not_worked_out(community: Community, clock: StaffClock) -> None:
    pay = dict(Payroll(MATRIC, YEARS, community, clock, date(2026, 12, 7)).tables())
    assert [run["status"] for run in pay["pay_runs"][-2:]] == ["paid", "draft"]
    assert {row["status"] for row in pay["statutory_filings"][-2:]} == {"generated"}


def test_a_filled_post_has_an_offer_and_the_first_weeks_of_the_new_one(community: Community) -> None:
    rows = dict(hiring.tables(MATRIC, community, TODAY))
    assert Counter(row["status"] for row in rows["job_posts"]) == {"closed": 12, "published": 2, "draft": 1}
    assert all(row["retain_until"] > TODAY for row in rows["applicants"])
    assert all(row["email"].endswith(".test") for row in rows["applicants"])
    hired = {row["id"] for row in rows["applicants"] if row["stage"] == "hired"}
    assert hired == {row["applicant_id"] for row in rows["offers"] if row["status"] == "accepted"}
    waiting = [row for row in rows["onboarding_tasks"] if row["done_at"] is None]
    assert waiting and all(row["due_on"] > TODAY for row in waiting)
    ids = {row["id"] for row in rows["applicants"]}
    assert {row["applicant_id"] for name in ("interviews", "offers") for row in rows[name]} <= ids


def test_reviews_end_with_the_year_and_nobody_reviews_themselves(community: Community) -> None:
    rows = dict(appraisal.tables(MATRIC, YEARS, community, TODAY))
    cycle = {row["id"]: row["status"] for row in rows["appraisal_cycles"]}
    assert list(cycle.values()) == ["closed", "closed", "open"]
    for row in rows["appraisal_reviews"]:
        assert row["staff_employment_id"] != row["reviewer_staff_profile_id"].replace("rp-", "emp-")
        assert (row["status"] == "signed_off") == (cycle[row["appraisal_cycle_id"]] == "closed")
        assert row["updated_at"] >= row["created_at"]
    states = Counter(row["status"] for row in rows["staff_observations"])
    assert states["acknowledged"] > states["shared"] > 0 and len(rows["staff_certifications"]) > 150
    assert all(
        row["observed_staff_profile_id"] != row["observer_staff_profile_id"] for row in rows["staff_observations"]
    )


@pytest.mark.parametrize("today", [date(2027, 1, 4), date(2027, 2, 1), date(2027, 6, 19)])
def test_nothing_was_done_after_today(today: date) -> None:
    years = academic_years(today)
    people = build(MATRIC, years)
    leave = StaffLeave(MATRIC, years, people.staff, [], today, people.staff[5].id, people.former)
    clock = StaffClock(MATRIC, years, people, leave, today, frozenset())
    made = [
        *hiring.tables(MATRIC, people, today),
        *clock.tables(),
        *Payroll(MATRIC, years, people, clock, today).tables(),
        *appraisal.tables(MATRIC, years, people, today),
    ]
    past = (
        *("created_at", "updated_at", "done_at", "at", "first_in_at", "published_at", "approved_at", "submitted_at"),
        *("completed_at", "signed_off_at", "shared_at", "acknowledged_at", "responded_at", "sent_at", "resolved_at"),
    )
    for table, rows in made:
        assert rows, table
        assert len({row["id"] for row in rows if "id" in row}) == sum("id" in row for row in rows), table
        for row in rows:
            late = {name: row[name] for name in past if row.get(name) and row[name].date() > today}
            assert not late, (table, late)


def test_only_the_accountant_among_the_own_roles_runs_the_payroll() -> None:
    runs = {key for key, (_, codes) in OWN_ROLES.items() if "m48.payroll.run" in codes}
    assert runs == {"accounts"}
    assert all("m48.payslip.read" in codes and len(set(codes)) == len(codes) for _, codes in OWN_ROLES.values())
