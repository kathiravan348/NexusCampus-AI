"""Counting a store (M57, NEX-919): what should be there, what was found, and who agreed."""

import random
from datetime import date, timedelta
from math import ceil
from typing import TYPE_CHECKING

from nexus.demo.attendance import at
from nexus.demo.duty import Duty, new_uuid
from nexus.demo.house_plan import HousePlan
from nexus.demo.institutions import Institution

if TYPE_CHECKING:
    from nexus.demo.stock import Stock

CUPBOARD = "PRIMARY"
NOTES = ("Two boxes were damp and thrown away.", "Taken without a note.", "Found in the wrong shelf.")


class CountSheets:
    def __init__(self, school: Institution, plan: HousePlan, duty: Duty, stock: "Stock") -> None:
        self.school, self.plan, self.duty, self.stock = school, plan, duty, stock
        self.random = random.Random(f"{school.key}:counts")  # noqa: S311
        self.base = {"tenant_id": school.tenant_id}

    def add(self, store: str, day: date, status: str, part: float = 1) -> list[tuple[str, int]]:
        """One count of a store, which the head approves on the same evening; `part` of its shelves are done."""
        number = len(self.stock.rows["stock_counts"]) + 1
        id_ = f"cnt-{self.school.short}-{number:03d}"
        keeper = self.duty.first(self.plan.stores[store].keeper, day).id
        shelves = [
            x for x, item in self.stock.items.items() if item.store == store or (store == CUPBOARD and item.cupboard)
        ]
        begun, handed_in, approved = at(day, 13, 0), at(day, 15, 30), at(day, 16, 30)
        planned, approved_now = status == "planned", status == "approved"
        made = at(min(day, self.duty.today) - timedelta(5), 10, 0)
        self.stock.rows["stock_counts"].append(
            {
                "id": id_,
                **self.base,
                "store_id": self.stock.store_id(store),
                "status": status,
                "scheduled_on": day,
                "started_at": None if planned else begun,
                "submitted_by_staff_profile_id": keeper if approved_now else None,
                "submitted_at": handed_in if approved_now else None,
                "approved_by_staff_profile_id": self.duty.head.id if approved_now else None,
                "approved_at": approved if approved_now else None,
                "created_at": made,
                "updated_at": approved if approved_now else made if planned else begun,
            }
        )
        found = []
        for n, item in enumerate(shelves[: 0 if planned else ceil(len(shelves) * part)]):
            there = self.stock.level[store, item]
            difference = self.random.choice((-2, -1, -1, 1)) if self.random.random() < 0.14 else 0
            difference = max(difference, -there)
            when = begun + timedelta(minutes=5 + 6 * n)
            found.append((item, difference))
            self.stock.rows["stock_count_lines"].append(
                {
                    "id": f"{id_.replace('cnt', 'cln', 1)}-{n + 1:02d}",
                    **self.base,
                    "client_id": new_uuid(self.random),
                    "stock_count_id": id_,
                    "stock_item_id": item,
                    "expected_quantity": there,
                    "counted_quantity": there + difference,
                    "variance": difference,
                    "note": None if not difference else NOTES[2] if difference > 0 else self.random.choice(NOTES[:2]),
                    "counted_by_staff_profile_id": keeper,
                    "counted_at": when,
                    "created_at": when + timedelta(minutes=1),
                }
            )
        return found
