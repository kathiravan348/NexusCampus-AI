"""What the generators of the campus year share (NEX-911): who is here, on which days, and a place to put rows."""

import hashlib
import random
from collections import defaultdict
from collections.abc import Iterable, Mapping
from datetime import UTC, date, datetime, timedelta
from typing import Any

from nexus.demo.attendance import at, since
from nexus.demo.calendar import AcademicYear
from nexus.demo.duty import Duty, new_uuid
from nexus.demo.institutions import Institution
from nexus.demo.people import Community, Learner, Place
from nexus.demo.structure import Row, Tables

RUPEE = 100


def clock(day: date, hhmm: str, minutes: int = 0) -> datetime:
    hour, minute = map(int, hhmm.split(":"))
    return at(day, hour, minute) + timedelta(minutes=minutes)


class Kit:
    def __init__(
        self,
        school: Institution,
        years: tuple[AcademicYear, ...],
        community: Community,
        today: date,
        focus: tuple[Learner, ...],
        averages: Mapping[str, float] | None = None,
    ) -> None:
        self.school, self.years, self.community, self.today = school, years, community, today
        self.plan, self.duty, self.start = school.campus, Duty(years, community, today), since(years, today)
        #: Learners of the demo accounts: they take part in everything, so these accounts have something to see.
        self.focus = focus
        self._averages = averages or {}
        self.rows: dict[str, list[Row]] = defaultdict(list)
        self.here: dict[int, list[tuple[Learner, Place]]] = {year.index: [] for year in years}
        for learner in community.learners:
            for place in learner.places:
                self.here[place.year].append((learner, place))
        #: Every school day that is over, and its year.
        self.days = [
            (year, day)
            for year in years
            for day in year.school_days(today)
            if self.start <= day and self.duty.past(day)
        ]

    def has(self, module: str) -> bool:
        return module not in self.school.without

    def average(self, learner: Learner) -> float:
        """Marks in percent over all exams shown; a usual value for who has none."""
        return self._averages.get(learner.id, 66.0)

    def random(self, name: str) -> random.Random:
        return random.Random(f"{self.school.key}:{name}")  # noqa: S311

    def of_age(self, year: AcademicYear, low: int, high: int = 99) -> list[Learner]:
        return [learner for learner, place in self.here[year.index] if low <= place.level.age <= high]

    def add(self, table: str, **row: Any) -> str:
        """Keeps a row and gives it a number, unless it names its own id; `""` for tables without one."""
        rows = self.rows[table]
        rows.append({"tenant_id": self.school.tenant_id, **row})
        return str(row.get("id", ""))

    def next_id(self, prefix: str, table: str) -> str:
        return f"{prefix}-{self.school.short}-{len(self.rows[table]) + 1:06d}"

    def back(self, count: int) -> date:
        """The school day so many ago; the first one shown when there are fewer."""
        return self.days[-min(count, len(self.days))][1]

    def nth_day(self, year: AcademicYear, number: int) -> date | None:
        """The nth school day of a year, or None when it lies before the time shown."""
        days = [day for day in year.school_days() if day.isoweekday() < 6]
        day = days[min(number, len(days)) - 1]
        return day if day >= self.start else None

    def teacher_of(self, year: AcademicYear, place: Place) -> str:
        return self.community.teaching.leaders[year.index, place.level.code, place.section]

    def place(self, learner: Learner, year: AcademicYear) -> Place | None:
        return next((place for place in learner.places if place.year == year.index), None)

    def tables(self, *names: str) -> Tables:
        return [(name, self.rows[name]) for name in names if self.rows[name]]


def instant(when: datetime) -> str:
    """A time inside a JSON value, as the modules write it."""
    return when.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def unique(*groups: Iterable[Learner]) -> list[Learner]:
    """Everybody once, in the order given."""
    return list({one.id: one for group in groups for one in group}.values())


def stamp(name: str) -> str:
    """A number that looks random and is the same on each run."""
    return new_uuid(random.Random(name))  # noqa: S311


def digits(name: str, count: int) -> str:
    return str(int(hashlib.sha256(name.encode()).hexdigest(), 16))[-count:]
