"""Leave of the staff in the last 24 months, and what is left of it (M49, NEX-895)."""

import random
from collections import Counter, defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, timedelta

from nexus.demo.attendance import at, since
from nexus.demo.calendar import AcademicYear
from nexus.demo.institutions import Institution
from nexus.demo.people import Staff
from nexus.demo.structure import Row, Tables
from nexus.demo.timetable import Slot


@dataclass(frozen=True)
class Kind:
    code: str
    name: str
    days: int
    carried: int
    reasons: tuple[str, ...]
    sensitive: bool = False
    share: int = 1


KINDS = (
    Kind("CL", "Casual leave", 12, 0, ("Family function.", "Work at the bank.", "Personal work.", "Travel."), share=5),
    Kind("SL", "Sick leave", 10, 5, ("Fever.", "Not well since the morning.", "Medical check-up."), True, share=3),
    Kind("EL", "Earned leave", 15, 15, ("Visit to the home town.", "Wedding in the family."), share=2),
)
#: Teachers on leave today: the lessons of the first two are covered, of the third in part, of the last not at all.
AWAY_TODAY = 4
SPELLS_A_YEAR = 6


@dataclass(frozen=True)
class Leave:
    row: Row
    staff: Staff
    days: tuple[date, ...]


class StaffLeave:
    """`leave` holds all requests, oldest first; `away` who is on leave on which day."""

    def __init__(
        self,
        school: Institution,
        years: tuple[AcademicYear, ...],
        staff: list[Staff],
        plan: list[Slot],
        today: date,
        demo_teacher: str,
        former: Sequence[Staff] = (),
    ) -> None:
        self.school, self.years, self.staff, self.plan, self.today = school, years, staff, plan, today
        self.former = former
        #: Is at work today: a visitor signs in as them.
        self.demo_teacher = demo_teacher
        self.random = random.Random(f"{school.key}:staff-leave")  # noqa: S311
        self.head, self.deputy = staff[0], staff[1]
        self.leave: list[Leave] = []
        self.away: dict[date, set[str]] = defaultdict(set)
        self.used: Counter[tuple[str, str, int, str]] = Counter()
        self.play()

    def ask(self, member: Staff, days: list[date], status: str, half: bool = False) -> None:
        rng = self.random
        if not all(member.is_here(day) for day in days):
            return
        amount = 0.5 if half else float(len(days))
        kinds = [k for k in KINDS if self.left(member, k, days[0].year) >= amount and (k.code == "CL" or not half)]
        if not kinds or self.away_on(member, days):
            return
        kind = rng.choices(kinds, [k.share for k in kinds])[0]
        asked = at(min(days[0], self.today) - timedelta(rng.randint(1, 5)), rng.randint(10, 18), rng.randint(0, 59))
        decided = at(asked.date(), 19, rng.randint(0, 59)) if status in ("approved", "rejected") else None
        row = {
            "id": f"slr-{self.school.short}-{len(self.leave) + 1:05d}",
            "tenant_id": self.school.tenant_id,
            "staff_profile_id": member.id,
            "leave_type_id": self.type_id(kind),
            "from": days[0],
            "to": days[-1],
            "half_day": "first_half" if half else "none",
            "days": amount,
            "reason": rng.choice(kind.reasons),
            "cover_needed": member.job.teaching,
            "document": None,
            "status": status,
            "decided_by_staff_profile_id": (self.deputy if member is self.head else self.head).id if decided else None,
            "decided_at": decided,
            "decision_note": "Exams are on that day, please choose another one." if status == "rejected" else None,
            "created_at": asked,
            "updated_at": decided or asked,
        }
        self.leave.append(Leave(row, member, tuple(days)))
        if status in ("approved", "pending"):
            self.used[member.id, kind.code, days[0].year, status] += round(amount * 2)
        if status == "approved":
            for day in days:
                self.away[day].add(member.id)

    def type_id(self, kind: Kind) -> str:
        return f"lvt-{self.school.short}-{kind.code}".lower()

    def left(self, member: Staff, kind: Kind, year: int) -> float:
        used = sum(self.used[member.id, kind.code, year, status] for status in ("approved", "pending"))
        return kind.days - used / 2

    def away_on(self, member: Staff, days: list[date]) -> bool:
        return any(member.id in self.away[day] for day in days)

    def _is_today(self, slot: Slot) -> bool:
        return slot.taught.year == self.years[-1].index and slot.weekday == self.today.isoweekday()

    def play(self) -> None:
        rng, start = self.random, since(self.years, self.today)
        this_year = self.years[-1]
        if this_year.is_school_day(self.today):
            teaching = {slot.taught.teacher for slot in self.plan if self._is_today(slot)}
            teachers = [s for s in self.staff if s.id in teaching and s.id != self.demo_teacher]
            for member in rng.sample(teachers, min(AWAY_TODAY, len(teachers))):
                self.ask(member, [self.today], "approved")
        for year in self.years:
            days = [day for day in year.school_days(self.today - timedelta(1)) if day >= start]
            for member in (*self.staff, *self.former):
                for _ in range(round(SPELLS_A_YEAR * len(days) / 270 * rng.uniform(0.5, 1.5))):
                    first = rng.randrange(len(days))
                    spell = days[first : first + rng.choice((1, 1, 1, 2, 3))]
                    # A spell does not run over a Sunday or a holiday.
                    if (spell[-1] - spell[0]).days != len(spell) - 1:
                        spell = spell[:1]
                    status = "rejected" if rng.random() < 0.03 else "approved"
                    self.ask(member, spell, status, half=len(spell) == 1 and rng.random() < 0.15)
        ahead = [d for d in (self.today + timedelta(n) for n in range(2, 14)) if this_year.is_school_day(d)]
        for member in rng.sample(self.staff[2:], 6) if ahead else ():
            self.ask(member, [rng.choice(ahead)], "pending")
        self.leave.sort(key=lambda one: (one.row["created_at"], one.row["id"]))

    def balances(self) -> list[Row]:
        rows = []
        for year in range(since(self.years, self.today).year, self.today.year + 1):
            for member in (*self.staff, *self.former):
                if member.started_on.year > year or (member.left_on and member.left_on.year < year):
                    continue
                for kind in KINDS:
                    taken, pending = (self.used[member.id, kind.code, year, x] / 2 for x in ("approved", "pending"))
                    rows.append(
                        {
                            "tenant_id": self.school.tenant_id,
                            "staff_profile_id": member.id,
                            "leave_type_id": self.type_id(kind),
                            "year": year,
                            "granted": kind.days,
                            "carried_forward": 0,
                            "taken": taken,
                            "pending": pending,
                            "available": kind.days - taken - pending,
                        }
                    )
        return rows

    def tables(self) -> Tables:
        opened = self.years[0].starts_on
        types = [
            {
                "id": self.type_id(kind),
                "tenant_id": self.school.tenant_id,
                "code": kind.code,
                "name": kind.name,
                "paid": True,
                "requires_document": False,
                "sensitive": kind.sensitive,
                "half_day_allowed": kind.code == "CL",
                "active": True,
            }
            for kind in KINDS
        ]
        policies = [
            {
                "id": self.type_id(kind).replace("lvt-", "lvp-"),
                "tenant_id": self.school.tenant_id,
                "leave_type_id": self.type_id(kind),
                "employment_types": ["permanent"],
                "accrual": "annual_grant",
                "days_per_year": kind.days,
                "carry_forward_max": kind.carried,
                "effective_from": opened,
            }
            for kind in KINDS
        ]
        return [
            ("leave_types", types),
            ("leave_policies", policies),
            ("staff_leave_requests", [one.row for one in self.leave]),
            ("leave_balances", self.balances()),
        ]
