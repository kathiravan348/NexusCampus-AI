"""Furniture, computers, buses and buildings, and the yearly walk to check them (M57, NEX-919)."""

import random
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta

from nexus.demo.attendance import at, since
from nexus.demo.calendar import AcademicYear, add_years
from nexus.demo.chart import EQUIPMENT
from nexus.demo.duty import Duty
from nexus.demo.house_plan import HousePlan, Thing
from nexus.demo.institutions import Institution
from nexus.demo.purchasing import Line, Want
from nexus.demo.structure import Row, Tables
from nexus.demo.vendor_bills import PAISE

CLASSES = "CLASSES"
#: What is left of the price when a thing has lived its life.
REST = 0.05
KEEPERS = {"it": "LAB", "lab": "LAB", "sports": "PET", "vehicle": "OFFICE", "building": "OFFICE"}


@dataclass(frozen=True)
class Spot:
    """Where a thing stands: the code of a room, if it is one, and how people call the place."""

    room: str | None
    name: str


def spots(school: Institution, places: tuple[str, ...]) -> list[Spot]:
    found = []
    for place in places:
        if place == CLASSES:
            found += [
                Spot(f"{level.code}-{x}", f"Classroom {level.code} {x}")
                for level in school.levels
                for x in level.sections
            ]
        elif place in school.rooms:
            found.append(Spot(place, school.rooms[place].name))
        elif place[0].isdigit():
            found.append(Spot(place, f"Classroom {place.replace('-', ' ')}"))
        else:
            found.append(Spot(None, place))
    return found


def room_id(school: Institution, code: str) -> str:
    return f"room-{school.short}-{code}".lower()


def worn(row: Row, day: date) -> int:
    """Value lost up to a day, worked out as the asset list of the product does."""
    life, start = row["useful_life_months"], row["purchased_on"]
    if life is None or day < start:
        return 0
    day = min(day, row["disposed_on"] or day)
    months = min(life, max(0, (day.year - start.year) * 12 + day.month - start.month - (day.day < start.day)))
    amount = (row["purchase_cost"] - row["residual_value"]) * months
    return int((2 * amount + life) // (2 * life))


def wants(plan: HousePlan, today: date) -> list[Want]:
    """The purchases that are not part of the monthly round."""
    extras = [
        Want(f"extra-{n}", today - timedelta(x.ago), x.job, x.trade, x.purpose, tuple(Line(*y) for y in x.lines),
             x.account, x.fate)
        for n, x in enumerate(plan.extras)
    ]  # fmt: skip
    return extras + [
        Want(x.code, today - timedelta(x.new[0]), "OFFICE", x.trade, f"{x.name}: {x.new[1]} new ones",
             (Line(x.name, x.new[1], x.cost),), EQUIPMENT)
        for x in plan.things
        if x.new[1]
    ]  # fmt: skip


class Things:
    def __init__(
        self,
        school: Institution,
        plan: HousePlan,
        years: tuple[AcademicYear, ...],
        duty: Duty,
        bought: dict[str, list[tuple[date, int]]],
        today: date,
    ) -> None:
        self.school, self.plan, self.years, self.duty, self.today = school, plan, years, duty, today
        self.opened = since(years, today)
        self.random = random.Random(f"{school.key}:things")  # noqa: S311
        self.rows: dict[str, list[Row]] = defaultdict(list)
        #: Code of a kind → its things, and the room of each.
        self.of: dict[str, list[Row]] = defaultdict(list)
        self.rooms: dict[str, str | None] = {}
        for thing in plan.things:
            self.make(thing, bought.get(thing.code, []))
        for number, year in enumerate(years[:-1], 1):
            self.walk(number, year.ends_on + timedelta(5), 1)
        self.walk(len(years), duty.workday(today - timedelta(4)), 0.25)

    def make(self, thing: Thing, bought: list[tuple[date, int]]) -> None:
        places = [spot for spot in spots(self.school, thing.places) for _ in range(thing.each)]
        fates, newest = dict(thing.fates), thing.new[1]
        for n, spot in enumerate(places, 1):
            if n > len(places) - newest:
                if not bought:
                    continue
                since_, cost = bought[0]
            else:
                since_ = add_years(self.today, -thing.ages[(n - 1) % len(thing.ages)]) - timedelta(20 + 3 * (n % 30))
                # What was there already came before the time shown; all else has an order.
                since_ = min(since_, self.opened - timedelta(30 + n % 60))
                cost = thing.cost * PAISE
            fate = fates.get(n, "in_use")
            ended = self.years[-2].ends_on - timedelta(12) if fate == "disposed" else None
            keeper = self.duty.first(KEEPERS.get(thing.category, "OFFICE"), self.today).id
            made = max(since_, min(self.opened, ended or self.opened))
            row: Row = {
                "id": f"ast-{self.school.short}-{thing.code}-{n:03d}".lower(),
                "tenant_id": self.school.tenant_id,
                "institution_id": self.school.institution_id,
                "tag": f"{thing.code}-{n:03d}",
                "name": thing.name,
                "category": thing.category,
                "location_text": spot.name,
                "custodian_staff_profile_id": keeper,
                "purchased_on": since_,
                "purchase_cost": cost,
                "currency": "INR",
                "depreciation_method": "straight_line" if thing.life else "none",
                "useful_life_months": thing.life or None,
                "residual_value": round(cost * REST),
                "status": fate,
                "disposed_on": ended,
                "created_at": at(made, 15, 0),
                "updated_at": at(ended or made, 15, 0),
            }
            self.rows["assets"].append(row)
            self.of[thing.code].append(row)
            self.rooms[row["id"]] = room_id(self.school, spot.room) if spot.room else None

    def walk(self, number: int, day: date, part: float) -> None:
        """Somebody looks for every thing on the list; `part` below 1: they are still at it (0.25: a quarter done)."""
        closed = part == 1
        id_ = f"aau-{self.school.short}-{number}"
        last = day + timedelta(8)
        self.rows["asset_audits"].append(
            {
                "id": id_,
                "tenant_id": self.school.tenant_id,
                "institution_id": self.school.institution_id,
                "status": "closed" if closed else "open",
                "started_on": day,
                "closed_on": last if closed else None,
                "created_at": at(day, 9, 0),
                "updated_at": at(last if closed else day, 16, 0),
            }
        )
        there = [x for x in self.rows["assets"] if x["purchased_on"] < day and (x["disposed_on"] or date.max) > day]
        # What was missing at the last walk is no longer looked for in this one.
        latest = number == len(self.years) - 1
        if not closed:
            there = [x for x in there if x["status"] != "lost"]
        for n, row in enumerate(there[: round(len(there) * part)]):
            result = "missing" if latest and row["status"] == "lost" else "found"
            if closed and result == "found" and self.random.random() < 0.03:
                result = "moved"
            if latest and row["status"] == "under_repair":
                result = "damaged"
            self.rows["asset_audit_lines"].append(
                {
                    "id": f"aal-{self.school.short}-{number}-{n + 1:04d}",
                    "tenant_id": self.school.tenant_id,
                    "asset_audit_id": id_,
                    "asset_id": row["id"],
                    "result": result,
                    "found_location_text": "Staff room" if result == "moved" else None,
                    "note": {
                        "missing": "Not in its place, nobody knows where it is.",
                        "damaged": "Does not work well, to be repaired.",
                    }.get(result),
                    "checked_by_staff_profile_id": self.duty.first("OFFICE", day).id,
                    "checked_at": at(day + timedelta(n * 7 // max(1, len(there)) if closed else 0), 10 + n % 6, n % 60),
                }
            )

    def tables(self) -> Tables:
        return [(name, self.rows[name]) for name in ("assets", "asset_audits", "asset_audit_lines")]
