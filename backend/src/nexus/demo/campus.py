"""The year on campus (NEX-911), worked out in the order in which each part needs the others."""

from collections import defaultdict
from collections.abc import Callable, Mapping
from datetime import date
from typing import Protocol

from nexus.demo.calendar import AcademicYear
from nexus.demo.canteen import Canteen
from nexus.demo.chart import BANK, COUNTER, ON_CARDS, TRIPS
from nexus.demo.clinic import Clinic
from nexus.demo.clubs_events import ClubsEvents
from nexus.demo.drills import Drills
from nexus.demo.gate import Gate
from nexus.demo.institutions import Institution
from nexus.demo.kit import Kit
from nexus.demo.library import Library
from nexus.demo.outings import Outings
from nexus.demo.people import Community, Learner
from nexus.demo.purse import Purse
from nexus.demo.school_shop import Shop
from nexus.demo.sports import Sports
from nexus.demo.structure import Tables
from nexus.demo.wellbeing import Wellbeing


class Part(Protocol):
    def tables(self) -> Tables: ...


class Campus:
    def __init__(
        self,
        school: Institution,
        years: tuple[AcademicYear, ...],
        community: Community,
        today: date,
        focus: tuple[Learner, ...],
        averages: Mapping[str, float] | None = None,
    ) -> None:
        self.kit = kit = Kit(school, years, community, today, focus, averages)
        clinic = Clinic(kit)
        self.parts: list[Part] = [clinic]
        if kit.has("M56"):
            purse = Purse(kit)
            canteen, shop = Canteen(kit, purse, clinic.allergic), Shop(kit, purse)
            purse.play()
            # Wallets come before the sales that name their entries.
            self.parts += [purse, canteen, shop]
        others: tuple[tuple[str, Callable[[Kit], Part]], ...] = (
            ("M39", Library), ("M60", Gate), ("M62", Wellbeing), ("M64", ClubsEvents), ("M65", Sports),
            ("M66", Outings), ("M85", Drills),
        )  # fmt: skip
        self.parts += [part(kit) for module, part in others if kit.has(module)]

    def takings(self) -> dict[date, dict[str, int]]:
        """Day → what the accounts have to show: money put on cards, spent with them, or paid for orders and trips."""
        days: dict[date, dict[str, int]] = defaultdict(lambda: defaultdict(int))

        def add(day: date, to: str, of: str, paise: int) -> None:
            days[day][to] += paise
            days[day][of] -= paise

        for row in self.kit.rows["wallet_entries"]:
            day = row["at"].date()
            if row["kind"] in ("top_up", "adjustment"):
                add(day, BANK, ON_CARDS, row["amount"])
            else:
                add(day, ON_CARDS, COUNTER, -row["amount"])
        for row in self.kit.rows["shop_orders"]:
            if row["collected_at"]:
                add(row["collected_at"].date(), BANK, COUNTER, row["total"])
        for row in self.kit.rows["meal_plans"]:
            add(row["starts_on"], BANK, COUNTER, row["price"])
        for row in self.kit.rows["trip_payments"]:
            if row["method"] == "online":
                add(row["at"].date(), BANK, TRIPS, row["amount"])
        return days

    def tables(self) -> Tables:
        return [table for part in self.parts for table in part.tables()]
