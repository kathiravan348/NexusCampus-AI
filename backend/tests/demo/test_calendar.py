"""Whatever day the demo is reset, that day is in the middle of a term (NEX-888)."""

from datetime import date, timedelta
from itertools import pairwise

import pytest

from nexus.demo.calendar import CLEAR_DAYS, SUNDAY, academic_years, add_months, add_years

EVERY_DAY = [date(2026, 12, 1) + timedelta(n) for n in range(800)]


def test_today_is_always_inside_the_second_term_and_away_from_holidays() -> None:
    for today in EVERY_DAY:
        this_year = academic_years(today)[-1]
        term = this_year.terms[1]
        assert term.starts_on + timedelta(40) < today <= term.ends_on, today
        assert all(abs((day - today).days) > CLEAR_DAYS for day, _ in this_year.holidays), today
        assert this_year.is_school_day(today) == (today.weekday() != SUNDAY), today


def test_the_years_cover_two_years_with_only_the_summer_break_between() -> None:
    for today in EVERY_DAY:
        years = academic_years(today)
        assert years[0].starts_on <= add_years(today, -2), today
        for before, after in pairwise(years):
            assert before.ends_on + timedelta(1) == add_months(after.starts_on, -1)
            assert before.label != after.label
        for year in years:
            assert year.starts_on == year.terms[0].starts_on
            assert year.ends_on == year.terms[-1].ends_on
            assert len(year.school_days()) > 230


@pytest.mark.parametrize(("day", "years", "expected"), [(date(2028, 2, 29), -1, date(2027, 2, 28))])
def test_a_leap_day_has_a_place_in_other_years(day: date, years: int, expected: date) -> None:
    assert add_years(day, years) == expected
