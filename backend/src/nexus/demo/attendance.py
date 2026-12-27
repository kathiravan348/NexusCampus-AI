"""Roll calls and leave of learners in the last 24 months (M17, NEX-895).

Python decides who was away or late; the database writes a mark for everyone else on the roll. That is why 900,000
marks take seconds and not minutes.
"""

import json
import random
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta

from sqlalchemy import Connection, text

from nexus.demo.calendar import INDIA, AcademicYear, add_months
from nexus.demo.institutions import Institution
from nexus.demo.people import Community, Learner, Place
from nexus.demo.structure import Row, Tables, group_id

MONTHS = 24
#: Learners who come to less than three quarters of the days.
OFTEN_AWAY = 0.06
WITH_LEAVE = 0.25
LATE = 0.012
#: Classes whose roll is still to be called today, next to the one of the demo's teacher.
NOT_YET_TODAY = 5
LOCKED_AFTER = timedelta(14)
REASONS = (
    "Fever, resting at home on the doctor's advice.",
    "Family wedding in Tirunelveli.",
    "Temple festival in our village.",
    "Dental appointment.",
    "Cold and cough.",
    "Grandmother is not well, we are visiting her.",
    "House warming of a close relative.",
    "Eye check-up at the hospital.",
    "Stomach upset since last night.",
    "உடல்நிலை சரியில்லை, ஒரு நாள் விடுப்பு தேவை.",
    "குடும்ப விழாவுக்காக ஊருக்குச் செல்கிறோம்.",
)


@dataclass
class Rolls:
    sessions: list[Row] = field(default_factory=list)
    #: Session, learner, status and minutes late of everyone who was not simply present.
    exceptions: list[Row] = field(default_factory=list)
    leave: list[Row] = field(default_factory=list)


def at(day: date, hour: int, minute: int = 0) -> datetime:
    return datetime.combine(day, time(hour, minute), INDIA)


def since(years: tuple[AcademicYear, ...], today: date) -> date:
    return max(add_months(today, -MONTHS), years[0].starts_on)


class _Plan:
    def __init__(
        self, school: Institution, years: tuple[AcademicYear, ...], community: Community, today: date, open_: Place
    ) -> None:
        self.school, self.years, self.community, self.today = school, years, community, today
        self.random = random.Random(f"{school.key}:attendance")  # noqa: S311
        self.rolls = Rolls()
        self.open = {(open_.level.code, open_.section)}
        classes = [(level.code, section) for level in school.levels for section in level.sections]
        self.open |= set(self.random.sample(classes, NOT_YET_TODAY))
        start = since(years, today)
        self.days = {
            (year.index, name): [
                day for day in year.school_days(today) if day >= start and day.isoweekday() in week.weekdays
            ]
            for year in years
            for name, week in school.weeks.items()
        }

    def session_id(self, year: AcademicYear, level: str, section: str, day: date) -> str:
        return f"ats-{group_id(self.school, year, level, section).removeprefix('clg-')}-{day:%m%d}"

    def called(self, level: str, section: str, day: date) -> bool:
        return day < self.today or (level, section) not in self.open

    def sessions(self) -> None:
        for year in self.years:
            for level in self.school.levels:
                for section in level.sections:
                    teacher = self.community.teaching.leaders[year.index, level.code, section]
                    for day in self.days[year.index, level.week]:
                        if not self.called(level.code, section, day):
                            continue
                        done = at(day, 9, self.random.randint(4, 14))
                        self.rolls.sessions.append(
                            {
                                "id": self.session_id(year, level.code, section, day),
                                "tenant_id": self.school.tenant_id,
                                "institution_id": self.school.institution_id,
                                "mode": "daily",
                                "date": day,
                                "class_group_id": group_id(self.school, year, level.code, section),
                                "taken_by_staff_profile_id": teacher,
                                "status": "locked" if self.today - day > LOCKED_AFTER else "submitted",
                                "submitted_at": done,
                                "created_at": at(day, 9, 0),
                                "updated_at": done,
                            }
                        )
        # The oldest day first, as if the classes had called their rolls day by day.
        self.rolls.sessions.sort(key=lambda row: (row["date"], row["submitted_at"], row["id"]))

    def _spells(self, days: list[date], rate: float) -> Iterator[list[date]]:
        """Runs of one to three school days, away for about `rate` of all days."""
        index = 0
        while index < len(days):
            if self.random.random() < rate / 1.8:
                length = self.random.choice((1, 1, 2, 2, 3))
                yield days[index : index + length]
                index += length
            index += 1

    def learner(self, one: Learner) -> None:
        rng = self.random
        rate = rng.uniform(0.4, 0.7) if rng.random() < OFTEN_AWAY else rng.triangular(0.0, 0.12, 0.03)
        for place in one.places:
            year = self.years[place.year]
            days = self.days[place.year, place.level.week]
            away: set[date] = set()
            for spell in self._spells(days, rate):
                away |= set(spell)
                asked = rng.random() < WITH_LEAVE
                refused = asked and rng.random() < 0.04
                if asked:
                    self.request(one, place, spell[0], spell[-1], "rejected" if refused else "approved")
                for day in spell:
                    self.exception(year, place, one, day, "on_leave" if asked and not refused else "absent")
            for day in days:
                if day not in away and rng.random() < LATE:
                    self.exception(year, place, one, day, "late", rng.choice((5, 5, 10, 10, 15, 20, 30)))

    def exception(
        self, year: AcademicYear, place: Place, one: Learner, day: date, status: str, minutes: int | None = None
    ) -> None:
        if self.called(place.level.code, place.section, day):
            self.rolls.exceptions.append(
                {
                    "session_id": self.session_id(year, place.level.code, place.section, day),
                    "learner_id": one.id,
                    "status": status,
                    "minutes_late": minutes,
                }
            )

    def request(self, one: Learner, place: Place, first: date, last: date, status: str) -> None:
        asked = at(min(first, self.today) - timedelta(1), self.random.randint(17, 20), self.random.randint(0, 59))
        decided = at(asked.date() + timedelta(1), 8, self.random.randint(0, 40)) if status != "pending" else None
        teacher = self.community.teaching.leaders[place.year, place.level.code, place.section]
        self.rolls.leave.append(
            {
                "id": f"lvr-{self.school.short}-{len(self.rolls.leave) + 1:05d}",
                "tenant_id": self.school.tenant_id,
                "learner_id": one.id,
                "requested_by_person_id": one.home.guardians[0].id,
                "from": first,
                "to": last,
                "reason": self.random.choice(REASONS),
                "status": status,
                "decided_by_staff_profile_id": teacher if decided else None,
                "decided_at": decided,
                "created_at": asked,
                "updated_at": decided or asked,
            }
        )

    def waiting(self) -> None:
        """Leave asked for the next days: a few in each open class, so its teacher finds some to decide."""
        ahead = [
            day
            for day in (self.today + timedelta(n) for n in range(1, 10))
            if any(year.is_school_day(day) for year in self.years) and day.isoweekday() < 6
        ]
        for one in self.community.learners:
            place = one.places[-1]
            is_open = (place.level.code, place.section) in self.open
            if one.status == "enrolled" and ahead and self.random.random() < (0.08 if is_open else 0.004):
                first = self.random.choice(ahead)
                self.request(one, place, first, first, "pending")


def plan(
    school: Institution, years: tuple[AcademicYear, ...], community: Community, today: date, open_: Place
) -> Rolls:
    """`open_` is the class of the demo's teacher: its roll of today waits for them."""
    made = _Plan(school, years, community, today, open_)
    made.sessions()
    for one in community.learners:
        made.learner(one)
    made.waiting()
    made.rolls.leave.sort(key=lambda row: (row["created_at"], row["id"]))
    return made.rolls


def tables(rolls: Rolls) -> Tables:
    return [("attendance_sessions", rolls.sessions), ("leave_requests", rolls.leave)]


def fill(conn: Connection, tenant_id: str, rolls: Rolls) -> int:
    """One mark for each learner on the roll of each session: `present` unless the plan says otherwise."""
    conn.execute(
        text(
            "CREATE TEMP TABLE demo_exceptions (session_id varchar, learner_id varchar, status varchar, "
            "minutes_late int, PRIMARY KEY (session_id, learner_id)) ON COMMIT DROP"
        )
    )
    conn.execute(
        text(
            "INSERT INTO demo_exceptions "
            "SELECT * FROM jsonb_populate_recordset(NULL::demo_exceptions, CAST(:x AS jsonb))"
        ),
        {"x": json.dumps(rolls.exceptions)},
    )
    conn.execute(text("ANALYZE demo_exceptions"))
    return conn.execute(
        text(
            "INSERT INTO attendance_marks (id, tenant_id, session_id, learner_id, status, minutes_late, method, "
            "marked_at, marked_by_staff_profile_id) "
            "SELECT 'atm' || substr(s.id, 4) || substr(e.learner_id, length(e.learner_id) - 5), s.tenant_id, s.id, "
            "e.learner_id, coalesce(x.status, 'present'), x.minutes_late, 'manual', s.submitted_at, "
            "s.taken_by_staff_profile_id "
            "FROM attendance_sessions s "
            "JOIN enrolments e ON e.class_group_id = s.class_group_id AND e.tenant_id = s.tenant_id "
            "LEFT JOIN demo_exceptions x ON x.session_id = s.id AND x.learner_id = e.learner_id "
            "WHERE s.tenant_id = :t ORDER BY s.list_order, e.learner_id"
        ),
        {"t": tenant_id},
    ).rowcount
