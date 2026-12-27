"""Fees and school buses of the Matric school (NEX-896). Today is a Monday."""

from collections import Counter, defaultdict
from datetime import date, timedelta
from typing import Any

import pytest

from nexus.demo import attendance, fees, timetable, transport
from nexus.demo.accounts import parent_of_two
from nexus.demo.calendar import academic_years
from nexus.demo.matric import MATRIC
from nexus.demo.people import Community, build
from nexus.demo.staff_leave import StaffLeave

TODAY = date(2026, 12, 28)
YEARS = academic_years(TODAY)
Rows = dict[str, list[dict[str, Any]]]


@pytest.fixture(scope="module")
def community() -> Community:
    return build(MATRIC, YEARS)


@pytest.fixture(scope="module")
def money(community: Community) -> Rows:
    riders = transport.rides(MATRIC, community)
    return dict(fees.plan(MATRIC, YEARS, community, riders, TODAY, parent_of_two(community)[1].home).tables())


@pytest.fixture(scope="module")
def buses(community: Community) -> Rows:
    place = parent_of_two(community)[1].places[-1]
    rolls = attendance.plan(MATRIC, YEARS, community, TODAY, place)
    teacher = community.teaching.leaders[2, place.level.code, place.section]
    plan = timetable.slots(MATRIC, YEARS, community.teaching)
    office = StaffLeave(MATRIC, YEARS, community.staff, plan, TODAY, teacher)
    riders = transport.rides(MATRIC, community)
    return dict(transport.tables(MATRIC, YEARS, community, riders, rolls, office, TODAY))


def test_yearly_fees_are_what_the_plan_for_the_demo_says(money: Rows) -> None:
    this_year = [row for row in money["fee_plans"] if row["academic_year_id"].endswith("2026")]
    totals = {row["name"]: sum(line["amount"] for line in row["lines"]) // 100 for row in this_year}
    assert totals.pop("School bus, 2026-27") == 9_000
    assert (min(totals.values()), max(totals.values()), len(totals)) == (20_000, 45_000, 14)
    for row in money["fee_plans"]:
        assert sum(part["sharePercentBasisPoints"] for part in row["instalments"]) == 10_000


def test_each_learner_gets_one_invoice_a_term(community: Community, money: Rows) -> None:
    plans = {row["id"]: row for row in money["fee_plans"]}
    school = [row for row in money["fee_invoices"] if plans[row["fee_plan_id"]]["program_id"]]
    assert len(school) == 6 * 1600  # the terms that began in the last 24 months
    assert len({(row["learner_id"], row["fee_plan_id"], row["instalment_code"]) for row in money["fee_invoices"]}) == (
        len(money["fee_invoices"])
    )
    assert all(row["issued_on"] <= TODAY for row in money["fee_invoices"])
    joined = {learner.id: learner for learner in community.learners}
    for row in money["fee_invoices"]:
        assert joined[row["learner_id"]].joined_on <= row["issued_on"]


def test_the_books_balance(money: Rows) -> None:
    by_invoice, by_payment = Counter[str](), Counter[str]()
    for part in money["fee_payment_allocations"]:
        by_invoice[part["invoice_id"]] += part["amount"]
        by_payment[part["payment_id"]] += part["amount"]
    assert {row["id"]: row["paid"] for row in money["fee_invoices"] if row["paid"]} == dict(by_invoice)
    assert {row["id"]: row["amount"] for row in money["fee_payments"]} == dict(by_payment)
    for row in money["fee_invoices"]:
        assert row["total"] == sum(line["amount"] - line["discount"] for line in row["lines"])
        open_ = "part_paid" if row["paid"] else "issued"
        assert row["status"] == ("paid" if row["paid"] == row["total"] else open_)


def test_some_pay_late_and_nobody_pays_tomorrow(money: Rows) -> None:
    paid_on: dict[str, date] = {}
    when = {row["id"]: row["received_at"].date() for row in money["fee_payments"]}
    for part in money["fee_payment_allocations"]:
        paid_on[part["invoice_id"]] = when[part["payment_id"]]
    assert max(when.values()) < TODAY
    past = [row for row in money["fee_invoices"] if row["due_on"] < TODAY]
    late = sum(row["paid"] < row["total"] or paid_on[row["id"]] > row["due_on"] for row in past) / len(past)
    assert 0.10 < late < 0.20
    owing = sum(row["paid"] < row["total"] for row in past) / len(past)
    assert 0.005 < owing < 0.05
    receipts = [row["received_at"] for row in money["fee_payments"]]
    assert receipts == sorted(receipts)


def test_a_younger_child_pays_less(community: Community, money: Rows) -> None:
    less = [row for row in money["concessions"] if row["kind"] == "sibling"]
    homes = {child.id: home for home in community.homes for child in home.children}
    assert len(less) > 200 and all(len(homes[row["learner_id"]].children) > 1 for row in less)


def test_the_demo_parent_still_owes_something(community: Community, money: Rows) -> None:
    family = {child.id for child in parent_of_two(community)[1].home.children}
    status = Counter(row["status"] for row in money["fee_invoices"] if row["learner_id"] in family)
    assert status["paid"] > 4 and status["part_paid"] == 1


def test_buses_are_not_overfull(buses: Rows) -> None:
    riders = {row["learner_id"] for row in buses["stop_assignments"] if row["valid_to"] is None}
    assert 230 < len(riders) < 310
    assert all(len(row["scheduled_riders"]) <= MATRIC.buses.seats for row in buses["transport_trips"])
    crew = [row[key] for row in buses["driver_assignments"] for key in row if key.endswith("staff_profile_id")]
    assert len(set(crew)) == 12


def test_a_morning_of_today_is_over_and_one_bus_was_late(buses: Rows) -> None:
    today = [row for row in buses["transport_trips"] if row["date"] == TODAY]
    assert Counter(row["status"] for row in today) == {"completed": 6, "scheduled": 6}
    assert max(row["ended_at"] for row in today if row["ended_at"]).hour == 9
    assert [row["delay_minutes"] for row in buses["delay_alerts"] if row["trip_id"].endswith(f"{TODAY:%Y%m%d}")] == [25]


def test_boardings_fit_the_trip_and_the_roll_call(buses: Rows) -> None:
    trips = {row["id"]: row for row in buses["transport_trips"]}
    seen: dict[tuple[str, str], list[str]] = defaultdict(list)
    for row in buses["boarding_scans"]:
        trip = trips[row["trip_id"]]
        assert trip["started_at"] <= row["at"] <= trip["ended_at"]
        assert row["learner_id"] in trip["scheduled_riders"]
        seen[row["trip_id"], row["learner_id"]].append(row["event"])
    assert set(map(tuple, seen.values())) == {("boarded", "alighted"), ("absent",)}
    away = sum(events == ["absent"] for events in seen.values()) / len(seen)
    assert 0.02 < away < 0.15
    days = {trips[row["trip_id"]]["date"] for row in buses["boarding_scans"]}
    assert len(days) == transport.DAYS_OF_BOARDING and max(days) - min(days) > timedelta(14)
