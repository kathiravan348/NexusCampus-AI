"""Repairs, regular services and rooms booked after lessons (M59, NEX-919)."""

import random
from collections import defaultdict
from datetime import date, datetime, timedelta

from nexus.demo.attendance import at, since
from nexus.demo.calendar import AcademicYear
from nexus.demo.duty import Duty, new_uuid
from nexus.demo.house_plan import Booking, HousePlan, Repair
from nexus.demo.institutions import Institution
from nexus.demo.structure import Row, Tables
from nexus.demo.things import Things, room_id, spots

#: Share of the working days with something to repair, and the days until each priority is done.
BREAKS = 0.32
DAYS = {"urgent": (0, 1), "high": (1, 3), "normal": (2, 7), "low": (5, 14)}
#: Repairs of this many days carry a hint for the kind and the priority.
HINTS = 150
AHEAD = 21
TABLES = ("facility_bookings", "maintenance_tickets", "maintenance_plans", "maintenance_ai_triages")


class Upkeep:
    def __init__(
        self,
        school: Institution,
        plan: HousePlan,
        years: tuple[AcademicYear, ...],
        duty: Duty,
        things: Things,
        today: date,
    ) -> None:
        self.school, self.plan, self.years, self.duty = school, plan, years, duty
        self.things, self.today, self.opened = things, today, since(years, today)
        self.random = random.Random(f"{school.key}:upkeep")  # noqa: S311
        self.base = {"tenant_id": school.tenant_id}
        self.teachers = tuple(dict.fromkeys(level.teachers for level in school.levels))
        self.rows: dict[str, list[Row]] = defaultdict(list)
        self.repairs()
        self.services()
        self.bookings()

    def repairs(self) -> None:
        for back in range((self.today - self.opened).days, 0, -1):
            day = self.today - timedelta(back)
            # The last days always bring something, so the list of today is never empty.
            recent = back in (2, 3, 5, 9)
            often = self.school.times(BREAKS, self.random) if self.duty.workday(day) == day else 0
            for _ in range(max(often, recent)):
                self.repair(self.random.choice(self.plan.repairs), day, waits=back == 9)

    def repair(self, one: Repair, day: date, waits: bool) -> None:
        rng, number = self.random, len(self.rows["maintenance_tickets"]) + 1
        asset, room, place = self.where(one.place, day)
        reported = at(day, rng.randint(9, 15), rng.randint(0, 59))
        took = self.duty.first(self.plan.menders.get(one.category, self.plan.menders[""]), day)
        low, high = DAYS[one.priority]
        # Bigger things wait for a part for weeks.
        days = 40 if waits else rng.randint(low, high)
        taken = reported + timedelta(minutes=30) if one.priority == "urgent" else self.morning(day, 1, 9)
        begun = taken + timedelta(minutes=40)
        solved = max(begun + timedelta(minutes=50), self.morning(day, days, 15))
        closed = self.morning(solved.date(), 2, 10)
        steps = [("assigned", taken), ("in_progress", begun), ("resolved", solved), ("closed", closed)]
        done = [(state, when) for state, when in steps if self.duty.past(when.date())]
        status, changed = done[-1] if done else ("open", reported)
        if waits and status == "in_progress":
            status = "on_hold"
        resolved = status in ("resolved", "closed")
        id_ = f"mtk-{self.school.short}-{number:04d}"
        reporter = self.duty.one((*self.teachers, "OFFICE", "LAB"), day, rng)
        self.rows["maintenance_tickets"].append(
            {
                "id": id_,
                **self.base,
                "client_id": new_uuid(rng),
                "institution_id": self.school.institution_id,
                "room_id": room,
                "asset_id": asset,
                "location_text": place,
                "category": one.category,
                "priority": one.priority,
                "description": one.text,
                "photo_file_ids": [],
                "reported_by_person_id": reporter.adult.id,
                "reported_at": reported,
                "status": status,
                "assigned_to_staff_profile_id": took.id if done else None,
                "resolved_at": solved if resolved else None,
                "resolution_note": one.fix if resolved else None,
                "created_at": reported + timedelta(minutes=1),
                "updated_at": max(changed, reported + timedelta(minutes=1)),
            }
        )
        if (self.today - day).days <= HINTS:
            self.hint(id_, one, reported + timedelta(minutes=2), taken if done else None)

    def morning(self, day: date, days: int, hour: int) -> datetime:
        return at(self.duty.workday(day + timedelta(days)), hour, self.random.randint(0, 30))

    def where(self, place: str, day: date) -> tuple[str | None, str | None, str | None]:
        if place in self.things.of:
            here = [x for x in self.things.of[place] if x["purchased_on"] <= day and x["status"] == "in_use"]
            one = self.random.choice(here)
            return one["id"], None, one["location_text"]
        spot = self.random.choice(spots(self.school, (place,)))
        assert spot.room
        return None, room_id(self.school, spot.room), None

    def hint(self, ticket: str, one: Repair, made: datetime, decided: datetime | None) -> None:
        """The hint for a new repair; one in seven is changed by the office, as its priority was too low."""
        other = decided is not None and one.priority == "high" and self.random.random() < 0.5
        self.rows["maintenance_ai_triages"].append(
            {
                "id": ticket.replace("mtk", "mtr", 1),
                **self.base,
                "ticket_id": ticket,
                "ai_generated": True,
                "suggested_category": one.category,
                "suggested_priority": "normal" if other else one.priority,
                "reasons": ["Words of the report fit this kind of repair.", "Similar repairs of the last year."],
                "decision": "pending" if decided is None else "edited" if other else "accepted",
                "final_category": one.category if other else None,
                "final_priority": one.priority if other else None,
                "decided_by_staff_profile_id": self.duty.first("OFFICE", made.date()).id if decided else None,
                "decided_at": max(decided, made + timedelta(minutes=5)) if decided else None,
                "created_at": made,
            }
        )

    def services(self) -> None:
        for one in self.plan.services:
            assets: list[str] = [x["id"] for x in self.things.of.get(one.place, []) if x["status"] == "in_use"]
            targets: list[tuple[str | None, str | None]] = [(id_, None) for id_ in assets] or [
                (None, room_id(self.school, one.place))
            ]
            for n, (asset, room) in enumerate(targets):
                next_ = self.today + timedelta(one.due + 7 * n)
                last = next_ - timedelta(one.every)
                self.rows["maintenance_plans"].append(
                    {
                        "id": f"mpl-{self.school.short}-{len(self.rows['maintenance_plans']) + 1:02d}",
                        **self.base,
                        "asset_id": asset,
                        "room_id": room,
                        "title": one.title,
                        "every_days": one.every,
                        "next_due_on": next_,
                        "last_done_on": last,
                        "assigned_to_staff_profile_id": self.duty.first(one.job, self.today).id,
                        "active": True,
                        "created_at": at(min(self.opened, last), 10, 0),
                        "updated_at": at(last, 16, 0),
                    }
                )

    def bookings(self) -> None:
        made: list[tuple[date, Booking]] = []
        for one in self.plan.bookings:
            day = self.opened + timedelta((one.weekday - 1 - self.opened.weekday()) % 7)
            while day <= self.today + timedelta(AHEAD):
                if any(year.is_school_day(day) for year in self.years):
                    made.append((day, one))
                day += timedelta(7 * one.every_weeks)
        taken: set[tuple[date, str]] = set()
        for day, one in sorted(made, key=lambda x: (x[0], x[1].start, x[1].purpose)):
            self.booking(day, one, free=(day, one.room) not in taken)
            taken.add((day, one.room))

    def booking(self, day: date, one: Booking, free: bool) -> None:
        """Asked for some days before; the second one for a room on the same day is refused."""
        number = len(self.rows["facility_bookings"]) + 1
        asked = max(self.opened, day - timedelta(self.random.randint(5, 12)))
        if not self.duty.past(asked):
            return
        decided = self.duty.workday(asked + timedelta(1))
        known = self.duty.past(decided)
        cancelled = known and free and self.random.random() < 0.03
        status = "requested" if not known else "cancelled" if cancelled else "confirmed" if free else "rejected"
        who, answered = self.duty.first(one.job, asked), status in ("confirmed", "rejected")
        self.rows["facility_bookings"].append(
            {
                "id": f"fbk-{self.school.short}-{number:04d}",
                **self.base,
                "room_id": room_id(self.school, one.room),
                "booked_by_person_id": who.adult.id,
                "purpose": one.purpose,
                "starts_at": at(day, int(one.start[:2]), int(one.start[3:])),
                "ends_at": at(day, int(one.end[:2]), int(one.end[3:])),
                "attendees": one.people,
                "status": status,
                "decided_by_staff_profile_id": self.duty.first("OFFICE", decided).id if answered else None,
                "decided_at": at(decided, 10, 0) if answered else None,
                "rejection_note": "The room is taken on this day." if status == "rejected" else None,
                "created_at": at(asked, 9, 30),
                "updated_at": at(decided, 10, 0) if known else at(asked, 9, 30),
            }
        )

    def tables(self) -> Tables:
        return [(name, self.rows[name]) for name in TABLES]
