"""Purchases from the request to the payment (M58, NEX-919). A step that would come after yesterday is left out, so the
newest purchases stand where they would stand in life: asked for, offered, on the way, billed or paid."""

import random
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from nexus.demo.attendance import at
from nexus.demo.duty import Duty
from nexus.demo.house_plan import HousePlan, Vendor
from nexus.demo.institutions import Institution
from nexus.demo.people import Staff, phone
from nexus.demo.structure import Row, Tables
from nexus.demo.vendor_bills import PAISE, VendorBills

WHY_BEST = ("Lowest total of all offers.", "Delivers within the week.", "Good deliveries in the last year.")
TABLES = (
    "vendors",
    "purchase_requisitions",
    "vendor_quotes",
    "procurement_quote_comparisons",
    "purchase_orders",
    "goods_receipts",
    "vendor_invoices",
    "purchase_three_way_matches",
)


@dataclass(frozen=True)
class Line:
    text: str
    quantity: int
    rupees: int
    item: str | None = None


@dataclass(frozen=True)
class Want:
    """Something to buy outside the monthly round."""

    key: str
    day: date
    job: str
    trade: str
    purpose: str
    lines: tuple[Line, ...]
    account: str
    fate: str = ""


class Purchasing:
    def __init__(self, school: Institution, plan: HousePlan, duty: Duty, opened: date) -> None:
        self.school, self.plan, self.duty = school, plan, duty
        self.random = random.Random(f"{school.key}:purchasing")  # noqa: S311
        self.base = {"tenant_id": school.tenant_id}
        self.rows: dict[str, list[Row]] = defaultdict(list)
        self.by_trade: dict[str, list[tuple[str, Vendor]]] = defaultdict(list)
        self.bills = VendorBills(school, plan, duty, self.rows)
        for number, vendor in enumerate(plan.vendors, 1):
            id_ = f"vnd-{school.short}-{number:02d}"
            self.rows["vendors"].append(
                {
                    "id": id_,
                    **self.base,
                    "name": vendor.name,
                    "code": f"V-{number:03d}",
                    "contact_name": vendor.contact,
                    "contact_email": f"office{number}@vendor.test",
                    "phone": phone(800_000 + number),
                    "status": "blocked" if vendor.blocked else "active",
                    "created_at": at(opened, 10, 0),
                    "updated_at": at(opened, 10, 0),
                }
            )
            if not vendor.blocked:
                self.by_trade[vendor.trade].append((id_, vendor))

    def tables(self) -> Tables:
        return [(name, self.rows[name]) for name in TABLES]

    def later(self, day: date, low: int, high: int) -> date:
        return self.duty.workday(day + timedelta(self.random.randint(low, high)))

    def buy(
        self,
        asked: date,
        who: Staff,
        trade: str,
        purpose: str,
        lines: Sequence[Line],
        account: str,
        store: str,
        fate: str = "",
    ) -> tuple[str, list[tuple[date, dict[str, int]]]]:
        """Number of the order (empty when there is none) and its deliveries: day and quantity of each stock item."""
        number = len(self.rows["purchase_requisitions"]) + 1
        id_, made = f"prq-{self.school.short}-{number:04d}", at(asked, 10, self.random.randint(0, 59))
        decided = self.later(asked, 1, 2)
        known = self.duty.past(decided) and fate not in ("draft", "asked")
        rejected = known and fate == "rejected"
        request: Row = {
            "id": id_,
            **self.base,
            "institution_id": self.school.institution_id,
            "number": f"PR-{number:03d}",
            "requested_by_staff_profile_id": who.id,
            "purpose": purpose,
            "currency": "INR",
            "status": "draft"
            if fate == "draft"
            else "submitted"
            if not known
            else "rejected"
            if rejected
            else "approved",
            "lines": [
                {
                    "lineNo": n,
                    "stockItemId": line.item,
                    "description": line.text,
                    "quantity": line.quantity,
                    "estimatedUnitCost": line.rupees * PAISE,
                }
                for n, line in enumerate(lines, 1)
            ],
            "submitted_at": None if fate == "draft" else made + timedelta(minutes=12),
            "decided_by_staff_profile_id": self.duty.head.id if known else None,
            "decided_at": at(decided, 16, 0) if known else None,
            "decision_note": "Not this year. Please ask again with the plan for the next one." if rejected else None,
            "created_at": made,
            "updated_at": at(decided, 16, 0) if known else made + timedelta(minutes=12),
        }
        self.rows["purchase_requisitions"].append(request)
        offered = self.later(decided, 2, 3)
        if not known or rejected or not self.duty.past(offered):
            return "", []
        quotes = self.offers(id_, trade, lines, offered)
        chosen_on = self.later(offered, 1, 2)
        chosen = self.compare(id_, quotes, at(offered, 17, 30), chosen_on, fate == "offers")
        if fate == "offers" or not self.duty.past(chosen_on):
            return "", []
        return self.order(request, chosen, lines, chosen_on, trade, account, store, fate)

    def price(self, number: str, trade: str) -> int:
        """What one piece of the first line costs with tax."""
        order = next(row for row in self.rows["purchase_orders"] if row["number"] == number)
        piece: int = order["lines"][0]["unitPrice"]
        return round(piece * (100 + self.plan.taxes[trade]) / 100)

    def offers(self, request: str, trade: str, lines: Sequence[Line], day: date) -> list[Row]:
        quotes = []
        for n, (vendor, _) in enumerate(self.by_trade[trade], 1):
            level, days = self.random.uniform(0.93, 1.08), self.random.randint(4, 12)
            prices = [max(1, round(line.rupees * level * self.random.uniform(0.98, 1.02))) * PAISE for line in lines]
            quotes.append(
                {
                    "id": f"{request.replace('prq', 'vqt', 1)}-{n}",
                    **self.base,
                    "requisition_id": request,
                    "vendor_id": vendor,
                    "quote_ref": f"Q-{request[-4:]}-{n}",
                    "currency": "INR",
                    "valid_until": day + timedelta(45),
                    "lines": [
                        {"lineNo": k, "unitPrice": price, "leadTimeDays": days} for k, price in enumerate(prices, 1)
                    ],
                    "total_amount": sum(line.quantity * price for line, price in zip(lines, prices, strict=True)),
                    "received_at": at(day, 11 + n, 10),
                    "created_at": at(day, 11 + n, 15),
                    "updated_at": at(day, 11 + n, 15),
                }
            )
        self.rows["vendor_quotes"] += quotes
        return quotes

    def compare(self, request: str, quotes: list[Row], made: datetime, day: date, open_: bool) -> Row:
        """The hint puts the lowest total first; now and then the office takes another offer."""
        ranked = sorted(quotes, key=lambda row: (row["total_amount"], row["id"]))
        known, other = self.duty.past(day) and not open_, self.random.random() < 0.12
        self.rows["procurement_quote_comparisons"].append(
            {
                "id": request.replace("prq", "pqc", 1),
                **self.base,
                "requisition_id": request,
                "ai_generated": True,
                "ranked_quote_ids": [row["id"] for row in ranked],
                "recommended_quote_id": ranked[0]["id"],
                "reasons": [WHY_BEST[0], self.random.choice(WHY_BEST[1:])],
                "decision": "pending" if not known else "overridden" if other else "accepted",
                "chosen_quote_id": ranked[1]["id"] if known and other else None,
                "decided_by_staff_profile_id": self.duty.head.id if known else None,
                "decided_at": at(day, 11, 0) if known else None,
                "created_at": made,
            }
        )
        return ranked[1 if other else 0]

    def order(
        self,
        request: Row,
        quote: Row,
        lines: Sequence[Line],
        day: date,
        trade: str,
        account: str,
        store: str,
        fate: str,
    ) -> tuple[str, list[tuple[date, dict[str, int]]]]:
        number = f"PO-{len(self.rows['purchase_orders']) + 1:03d}"
        id_ = request["id"].replace("prq", "por", 1)
        clerk = self.duty.first("OFFICE", day)
        prices = [line["unitPrice"] for line in quote["lines"]]
        issued = at(day, 15, 0)
        row: Row = {
            "id": id_,
            **self.base,
            "institution_id": self.school.institution_id,
            "number": number,
            "requisition_id": request["id"],
            "vendor_id": quote["vendor_id"],
            "vendor_quote_id": quote["id"],
            "currency": "INR",
            "status": "issued",
            "lines": [
                {
                    "lineNo": n,
                    "stockItemId": line.item,
                    "description": line.text,
                    "quantity": line.quantity,
                    "unitPrice": price,
                }
                for n, (line, price) in enumerate(zip(lines, prices, strict=True), 1)
            ],
            "total_amount": quote["total_amount"],
            "issued_by_staff_profile_id": clerk.id,
            "issued_at": issued,
            "cancel_reason": None,
            "created_at": at(day, 12, 0),
            "updated_at": issued,
        }
        self.rows["purchase_orders"].append(row)
        if fate == "cancelled":
            stopped = self.later(day, 3, 5)
            if self.duty.past(stopped):
                row |= {
                    "status": "cancelled",
                    "cancel_reason": "The firm cannot deliver this year.",
                    "updated_at": at(stopped, 11, 0),
                }
            return number, []
        due = self.duty.workday(day + timedelta(quote["lines"][0]["leadTimeDays"]))
        full = [line.quantity for line in lines]
        parts = [(due, full)]
        if fate == "short":
            half = [*full[:-1], full[-1] // 2]
            parts = [(due, half), (self.later(due, 9, 12), [0] * (len(full) - 1) + [full[-1] - half[-1]])]
        parts = [(when, amounts) for when, amounts in parts if self.duty.past(when)]
        self.receive(row, parts, store)
        if len(parts) == (2 if fate == "short" else 1):
            self.bills.add(row, prices, self.later(parts[-1][0], 0, 2), trade, account, fate)
        return number, [
            (when, {line.item: n for line, n in zip(lines, amounts, strict=True) if line.item and n})
            for when, amounts in parts
        ]

    def receive(self, order: Row, parts: list[tuple[date, list[int]]], store: str) -> None:
        total = [0] * len(order["lines"])
        for n, (when, amounts) in enumerate(parts, 1):
            total = [a + b for a, b in zip(total, amounts, strict=True)]
            done = total == [line["quantity"] for line in order["lines"]]
            order |= {"status": "received" if done else "partially_received", "updated_at": at(when, 11, 45)}
            self.rows["goods_receipts"].append(
                {
                    "id": f"{order['id'].replace('por', 'grn', 1)}-{n}",
                    **self.base,
                    "purchase_order_id": order["id"],
                    "store_id": store,
                    "received_by_staff_profile_id": self.duty.first("OFFICE", when).id,
                    "received_at": at(when, 11, 30),
                    "lines": [
                        {"lineNo": k, "receivedQuantity": x, "acceptedQuantity": x, "rejectionNote": None}
                        for k, x in enumerate(amounts, 1)
                        if x
                    ],
                    "created_at": at(when, 11, 45),
                }
            )
