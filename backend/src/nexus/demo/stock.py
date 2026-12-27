"""Stores, what comes in and goes out, counts and hints to order (M57, NEX-919). The weeks are played one by one, so
no store gives out what it does not have, and each delivery belongs to an order of `purchasing.py`."""

import random
from collections import defaultdict
from datetime import date, timedelta
from math import ceil

from nexus.demo.attendance import at, since
from nexus.demo.calendar import AcademicYear
from nexus.demo.duty import Duty, new_uuid
from nexus.demo.house_plan import HousePlan, Item
from nexus.demo.institutions import Institution
from nexus.demo.purchasing import Line, Purchasing, Want
from nexus.demo.stock_count import CUPBOARD, CountSheets
from nexus.demo.structure import Row, Tables
from nexus.demo.vendor_bills import PAISE

#: Share of the weeks in which somebody takes an item.
TAKEN = 0.55
TABLES = (
    "inventory_stores",
    "stock_items",
    "stock_movements",
    "stock_levels",
    "stock_counts",
    "stock_count_lines",
    "stock_reorder_suggestions",
)


class Stock:
    def __init__(
        self,
        school: Institution,
        plan: HousePlan,
        years: tuple[AcademicYear, ...],
        duty: Duty,
        purchasing: Purchasing,
        today: date,
        wants: list[Want],
    ) -> None:
        self.school, self.plan, self.years, self.duty = school, plan, years, duty
        self.purchasing, self.today, self.opened = purchasing, today, since(years, today)
        self.random = random.Random(f"{school.key}:stock")  # noqa: S311
        self.base = {"tenant_id": school.tenant_id}
        self.rows: dict[str, list[Row]] = defaultdict(list)
        self.items = {self.item_id(item): item for item in plan.items}
        self.level: dict[tuple[str, str], int] = defaultdict(int)
        #: Deliveries on the way: day → number of the order, store and quantities.
        self.coming: dict[date, list[tuple[str, str, dict[str, int]]]] = defaultdict(list)
        self.ordered: dict[str, date] = {}
        self.wants = sorted(wants, key=lambda want: want.day)
        #: Purchases outside the monthly round: the days on which each came, and what one piece cost with tax.
        self.bought: dict[str, list[tuple[date, int]]] = {}
        self.sheets = CountSheets(school, plan, duty, self)
        self._setup()
        monday = self.opened + timedelta(-self.opened.weekday() % 7)
        while monday < today:
            self.week(monday)
            monday += timedelta(7)
        self.others(today)
        self.arrive(today)
        self.now()

    def store_id(self, code: str) -> str:
        return f"ist-{self.school.short}-{code}".lower()

    def item_id(self, item: Item) -> str:
        return f"itm-{self.school.short}-{item.sku}".lower()

    def _setup(self) -> None:
        stamp = at(self.opened, 9, 0)
        times = {"created_at": stamp, "updated_at": stamp}
        for code, store in self.plan.stores.items():
            self.rows["inventory_stores"].append(
                {
                    "id": self.store_id(code),
                    **self.base,
                    "institution_id": self.school.institution_id,
                    "name": store.name,
                    "code": code,
                    "custodian_staff_profile_id": self.duty.first(store.keeper, self.today).id,
                    "active": True,
                    **times,
                }
            )
        for id_, item in self.items.items():
            self.rows["stock_items"].append(
                {
                    "id": id_,
                    **self.base,
                    "sku": item.sku,
                    "name": item.name,
                    "unit": item.unit,
                    "reorder_level": ceil(item.monthly * 1.5),
                    "reorder_quantity": item.monthly * 4,
                    "unit_cost": item.cost * PAISE,
                    "currency": "INR",
                    "active": True,
                    **times,
                }
            )
            first = round(item.monthly * self.random.uniform(1.5, 5)) + 1
            self.move(id_, item.store, "adjustment", first, self.opened, 9, "Counted on the first day")
            if item.cupboard:
                self.move(id_, CUPBOARD, "adjustment", item.monthly, self.opened, 9, "Counted on the first day")

    def move(
        self,
        item: str,
        store: str,
        kind: str,
        quantity: int,
        day: date,
        hour: int,
        reason: str | None = None,
        other: str | None = None,
        to: str | None = None,
    ) -> None:
        when = at(day, hour, self.random.randint(0, 50))
        self.level[store, item] += -quantity if kind in ("issue", "transfer_out") else quantity
        assert self.level[store, item] >= 0, (store, item)
        self.rows["stock_movements"].append(
            {
                "id": f"smv-{self.school.short}-{len(self.rows['stock_movements']) + 1:05d}",
                **self.base,
                "client_id": new_uuid(self.random),
                "store_id": self.store_id(store),
                "stock_item_id": item,
                "kind": kind,
                "quantity": quantity,
                "counterpart_store_id": self.store_id(other) if other else None,
                "issued_to_staff_profile_id": to,
                "reason": reason,
                "recorded_by_staff_profile_id": self.duty.first(self.plan.stores[store].keeper, day).id,
                "occurred_at": when,
                "created_at": when + timedelta(minutes=2),
            }
        )

    def arrive(self, before: date) -> None:
        for day in sorted(day for day in self.coming if day < before):
            for order, store, amounts in self.coming.pop(day):
                for item, quantity in amounts.items():
                    self.move(item, store, "receipt", quantity, day, 11, order)

    def week(self, monday: date) -> None:
        self.arrive(monday)
        year = next((y for y in reversed(self.years) if y.starts_on <= monday), self.years[0])
        if monday.day <= 7:
            self.fill_cupboard(monday)
        if year.is_school_day(monday):
            for id_, item in self.items.items():
                share = 1 / 3 if item.cupboard else 0
                self.take(id_, item.store, item.monthly * (1 - share), monday)
                if share:
                    self.take(id_, CUPBOARD, item.monthly * share, monday)
        if (monday.day - 1) // 7 in (0, 2) and self.duty.past(monday):
            self.others(monday)
            self.reorder(monday)
        # Every store is counted when a term ends.
        if any(monday <= term.ends_on < monday + timedelta(7) for y in self.years for term in y.terms):
            self.count(monday + timedelta(4))

    def take(self, id_: str, store: str, monthly: float, day: date) -> None:
        if self.random.random() > TAKEN:
            return
        wanted = max(1, round(monthly / 4.3 / TAKEN * self.random.uniform(0.5, 1.5)))
        quantity = min(wanted, self.level[store, id_])
        if quantity:
            to = self.duty.one(self.plan.stores[store].users, day, self.random)
            self.move(id_, store, "issue", quantity, day, 10, to=to.id)

    def fill_cupboard(self, day: date) -> None:
        for id_, item in self.items.items():
            quantity = min(ceil(item.monthly / 3), self.level[item.store, id_]) if item.cupboard else 0
            if quantity:
                self.move(id_, item.store, "transfer_out", quantity, day, 9, "For the primary block", CUPBOARD)
                self.move(id_, CUPBOARD, "transfer_in", quantity, day, 9, "For the primary block", item.store)

    def reorder(self, day: date) -> None:
        """What is short is asked for in one request for each trade and store."""
        short: dict[tuple[str, str], list[str]] = defaultdict(list)
        for id_, item in self.items.items():
            waiting = self.ordered.get(id_)
            if self.level[item.store, id_] < ceil(item.monthly * 1.5) and (waiting is None or waiting < day):
                short[item.store, item.trade].append(id_)
        for (store, trade), ids in short.items():
            who = self.duty.first(self.plan.stores[store].keeper, day)
            lines = [Line(self.items[x].name, self.items[x].monthly * 4, self.items[x].cost, x) for x in ids]
            for id_ in ids:
                self.suggest(id_, store, day - timedelta(1), who.id)
                # No second request for the next five weeks, even if this one is late.
                self.ordered[id_] = day + timedelta(35)
            purpose = f"Refill of the {self.plan.stores[store].name.lower()}"
            order, deliveries = self.purchasing.buy(day, who, trade, purpose, lines, "5130", self.store_id(store))
            for when, amounts in deliveries:
                self.coming[when].append((order, store, amounts))

    def others(self, before: date) -> None:
        while self.wants and self.wants[0].day < before:
            want = self.wants.pop(0)
            number, came = self.purchasing.buy(
                want.day,
                self.duty.first(want.job, want.day),
                want.trade,
                want.purpose,
                want.lines,
                want.account,
                self.store_id("OFFICE"),
                want.fate,
            )
            price = self.purchasing.price(number, want.trade) if came else 0
            self.bought[want.key] = [(day, price) for day, _ in came]

    def suggest(self, id_: str, store: str, day: date, decided_by: str | None) -> None:
        item, left = self.items[id_], self.level[store, id_]
        made = at(day, 18, 0)
        self.rows["stock_reorder_suggestions"].append(
            {
                "id": f"srs-{self.school.short}-{len(self.rows['stock_reorder_suggestions']) + 1:04d}",
                **self.base,
                "store_id": self.store_id(store),
                "stock_item_id": id_,
                "suggested_quantity": item.monthly * 4,
                "reasons": [f"{left} left in the store.", f"About {item.monthly} are used in a month."],
                "decision": "accepted" if decided_by else "pending",
                "decided_by_staff_profile_id": decided_by,
                "decided_at": made + timedelta(hours=15) if decided_by else None,
                "created_at": made,
            }
        )

    def count(self, day: date) -> None:
        if not self.duty.past(day):
            return
        self.arrive(day)
        for code in self.plan.stores:
            for id_, difference in self.sheets.add(code, day, "approved"):
                if difference:
                    self.move(id_, code, "count_correction", difference, day, 17, "count")

    def now(self) -> None:
        """Today: one count is half done, one is planned, and three hints wait for an answer."""
        yesterday = self.duty.workday(self.today - timedelta(3))
        self.sheets.add("OFFICE", min(yesterday, self.today - timedelta(1)), "counting", part=0.5)
        self.sheets.add(
            "LAB" if "LAB" in self.plan.stores else "CARE", self.duty.workday(self.today + timedelta(6)), "planned"
        )
        free = [x for x in self.items if self.ordered.get(x, date.min) < self.today]
        for id_ in sorted(free, key=lambda x: self.level[self.items[x].store, x] / self.items[x].monthly)[:3]:
            self.suggest(id_, self.items[id_].store, self.today - timedelta(1), None)
        self.rows["stock_levels"] = [
            {**self.base, "store_id": self.store_id(store), "stock_item_id": item, "on_hand": quantity}
            for (store, item), quantity in self.level.items()
        ]

    def tables(self) -> Tables:
        return [(name, self.rows[name]) for name in TABLES]
