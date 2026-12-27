"""Academic years of the demo, placed around "today" (NEX-888): this year is always in the middle of its second term.

`today` is an argument, so tests do not depend on the clock. The caller passes the day in India, not UTC (D352).
"""

import calendar as month_lengths
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

INDIA = ZoneInfo("Asia/Kolkata")
SUNDAY = 6
#: No holiday stands this close to today, so the demo never opens on an empty day in the week.
CLEAR_DAYS = 7
YEARS = 3
#: Month and day of the holidays that keep their date, and Deepavali by year.
FIXED = (
    (1, 1, "New Year's Day"),
    (1, 14, "Bhogi"),
    (1, 15, "Pongal"),
    (1, 16, "Thiruvalluvar Day"),
    (1, 26, "Republic Day"),
    (4, 14, "Tamil New Year"),
    (5, 1, "May Day"),
    (8, 15, "Independence Day"),
    (10, 2, "Gandhi Jayanti"),
    (12, 25, "Christmas"),
)
DEEPAVALI = {2024: (10, 31), 2025: (10, 20), 2026: (11, 8), 2027: (10, 29), 2028: (10, 17)}


def india_today() -> date:
    return datetime.now(INDIA).date()


def add_months(day: date, months: int) -> date:
    """The first of the month `months` away."""
    index = day.year * 12 + day.month - 1 + months
    return date(index // 12, index % 12 + 1, 1)


def add_years(day: date, years: int) -> date:
    """The same day another year; 29 February becomes the 28th."""
    year = day.year + years
    return day.replace(year=year, day=min(day.day, month_lengths.monthrange(year, day.month)[1]))


@dataclass(frozen=True)
class Term:
    name: str
    starts_on: date
    ends_on: date


@dataclass(frozen=True)
class AcademicYear:
    #: 0 is the oldest, 2 this year.
    index: int
    label: str
    starts_on: date
    ends_on: date
    terms: tuple[Term, ...]
    holidays: tuple[tuple[date, str], ...]

    def is_school_day(self, day: date) -> bool:
        in_term = any(term.starts_on <= day <= term.ends_on for term in self.terms)
        return in_term and day.weekday() != SUNDAY and all(day != holiday for holiday, _ in self.holidays)

    def school_days(self, until: date | None = None) -> list[date]:
        last = min(self.ends_on, until) if until else self.ends_on
        days = (self.starts_on + timedelta(n) for n in range((last - self.starts_on).days + 1))
        return [day for day in days if self.is_school_day(day)]

    def row(self, id_: str, tenant_id: str, institution_id: str) -> dict[str, Any]:
        return {
            "id": id_,
            "tenant_id": tenant_id,
            "institution_id": institution_id,
            "academic_year": self.label,
            "starts_on": self.starts_on.isoformat(),
            "ends_on": self.ends_on.isoformat(),
            "display_calendar": "gregory",
            "periods": [
                {
                    "id": f"{id_}-t{number}",
                    "kind": "term",
                    "name": term.name,
                    "startsOn": term.starts_on.isoformat(),
                    "endsOn": term.ends_on.isoformat(),
                }
                for number, term in enumerate(self.terms, 1)
            ],
            "holidays": [{"date": day.isoformat(), "name": name} for day, name in self.holidays],
        }


def _holidays(starts_on: date, ends_on: date, today: date) -> tuple[tuple[date, str], ...]:
    found: list[tuple[date, str]] = []
    for year in range(starts_on.year, ends_on.year + 1):
        found += [(date(year, month, day), name) for month, day, name in FIXED]
        if year in DEEPAVALI:
            found.append((date(year, *DEEPAVALI[year]), "Deepavali"))
    return tuple(sorted((d, n) for d, n in found if starts_on <= d <= ends_on and abs((d - today).days) > CLEAR_DAYS))


def _year(index: int, starts_on: date, today: date) -> AcademicYear:
    """Eleven months of three terms with a week between them; the twelfth month is the summer break."""
    ends_on = add_months(starts_on, 11) - timedelta(1)
    second, third = add_months(starts_on, 4), add_months(starts_on, 8)
    week = timedelta(7)
    return AcademicYear(
        index=index,
        label=f"{starts_on.year}-{(starts_on.year + 1) % 100:02d}",
        starts_on=starts_on,
        ends_on=ends_on,
        terms=(
            Term("Term 1", starts_on, second - week - timedelta(1)),
            Term("Term 2", second, third - week - timedelta(1)),
            Term("Term 3", third, ends_on),
        ),
        holidays=_holidays(starts_on, ends_on, today),
    )


def academic_years(today: date) -> tuple[AcademicYear, ...]:
    """The two finished years and this one, which began on the first of the month five and a half to six months ago."""
    this_year = add_months(today, -6)
    return tuple(_year(i, add_months(this_year, 12 * (i - YEARS + 1)), today) for i in range(YEARS))
