"""Who has a job on a given day, and the days the office works (NEX-919)."""

import random
from datetime import date, timedelta
from uuid import UUID

from nexus.demo.calendar import SUNDAY, AcademicYear
from nexus.demo.people import Community, Staff


class Duty:
    def __init__(self, years: tuple[AcademicYear, ...], community: Community, today: date) -> None:
        self.today = today
        self.holidays = {day for year in years for day, _ in year.holidays}
        self.by_job: dict[str, list[Staff]] = {}
        for member in community.everyone:
            self.by_job.setdefault(member.job.code, []).append(member)
        self.head = community.staff[0]

    def staff(self, job: str) -> list[Staff]:
        """Those with a job; in a small place without it, whoever does it: the office, or the head."""
        return self.by_job.get(job) or self.by_job.get("OFFICE") or [self.head]

    def first(self, job: str, day: date) -> Staff:
        """The one who does the paper work of a job: whoever is here and stands first in the list."""
        people = self.staff(job)
        return next((one for one in people if one.is_here(day)), people[0])

    def one(self, jobs: tuple[str, ...], day: date, rng: random.Random) -> Staff:
        return rng.choice([one for job in jobs for one in self.staff(job) if one.is_here(day)])

    def workday(self, day: date) -> date:
        while day.weekday() == SUNDAY or day in self.holidays:
            day += timedelta(1)
        return day

    def past(self, day: date) -> bool:
        """What happened today is left out, so nothing carries an hour that has not come yet."""
        return day < self.today


def new_uuid(rng: random.Random) -> str:
    return str(UUID(int=rng.getrandbits(128), version=4))
