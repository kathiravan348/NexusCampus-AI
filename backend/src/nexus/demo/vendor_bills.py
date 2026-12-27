"""Bills of vendors: compared with order and delivery, accepted by the head and paid (M58, NEX-919)."""

import random
from dataclasses import dataclass
from datetime import date, timedelta

from nexus.demo.attendance import at
from nexus.demo.duty import Duty
from nexus.demo.house_plan import HousePlan
from nexus.demo.institutions import Institution
from nexus.demo.structure import Row

PAISE = 100
DAYS_TO_PAY = 30


@dataclass(frozen=True)
class Money:
    """A bill the school accepted, or paid."""

    day: date
    vendor: str
    order: str
    account: str
    amount: int


class VendorBills:
    """`accepted` and `paid` feed the accounts."""

    def __init__(self, school: Institution, plan: HousePlan, duty: Duty, rows: dict[str, list[Row]]) -> None:
        self.plan, self.duty, self.rows = plan, duty, rows
        self.random = random.Random(f"{school.key}:bills")  # noqa: S311
        self.base = {"tenant_id": school.tenant_id}
        self.accepted: list[Money] = []
        self.paid: list[Money] = []

    def later(self, day: date, low: int, high: int) -> date:
        return self.duty.workday(day + timedelta(self.random.randint(low, high)))

    def add(self, order: Row, prices: list[int], day: date, trade: str, account: str, fate: str) -> None:
        """The three papers are compared; a bill with another price goes back, and a right one follows."""
        if not self.duty.past(day):
            return
        if fate == "price":
            answer = self.later(day, 2, 4)
            # The newest one still waits for an answer.
            open_ = order["created_at"].date() > self.duty.today - timedelta(DAYS_TO_PAY)
            wrong = self.invoice(order, [prices[0] + 2 * PAISE, *prices[1:]], day, trade, 1)
            if open_ or not self.duty.past(answer):
                return
            wrong |= {
                "status": "rejected",
                "rejection_note": "The price in line 1 is not the one of the order.",
                "updated_at": at(answer, 12, 0),
            }
            day = self.later(answer, 2, 4)
            if not self.duty.past(day):
                return
        row = self.invoice(order, prices, day, trade, 2 if fate == "price" else 1)
        approved = self.later(day, 2, 4)
        if fate == "wait" or not self.duty.past(approved):
            return
        vendor = next(v["name"] for v in self.rows["vendors"] if v["id"] == order["vendor_id"])
        self.accepted.append(Money(approved, vendor, order["number"], account, row["total_amount"]))
        row |= {
            "status": "approved",
            "approved_by_staff_profile_id": self.duty.head.id,
            "approved_at": at(approved, 16, 30),
            "updated_at": at(approved, 16, 30),
        }
        paid = self.later(approved, 10, DAYS_TO_PAY - 8)
        if self.duty.past(paid):
            self.paid.append(Money(paid, vendor, order["number"], account, row["total_amount"]))
            row |= {"status": "paid", "updated_at": at(paid, 12, 0)}
            order |= {"status": "closed", "updated_at": at(paid, 12, 0)}

    def invoice(self, order: Row, prices: list[int], day: date, trade: str, number: int) -> Row:
        subtotal = sum(line["quantity"] * price for line, price in zip(order["lines"], prices, strict=True))
        tax = round(subtotal * self.plan.taxes[trade] / 100)
        made, same = at(day, 14, 0), subtotal == order["total_amount"]
        row: Row = {
            "id": f"{order['id'].replace('por', 'vin', 1)}-{number}",
            **self.base,
            "vendor_id": order["vendor_id"],
            "purchase_order_id": order["id"],
            "invoice_number": f"{order['vendor_id'][-2:]}/{order['number'][3:]}{'' if number == 1 else '-R'}",
            "invoice_date": day,
            "due_date": day + timedelta(DAYS_TO_PAY),
            "currency": "INR",
            "subtotal_amount": subtotal,
            "tax_amount": tax,
            "total_amount": subtotal + tax,
            "status": "matched" if same else "mismatch",
            "approved_by_staff_profile_id": None,
            "approved_at": None,
            "rejection_note": None,
            "created_at": made,
            "updated_at": made,
        }
        self.rows["vendor_invoices"].append(row)
        self.rows["purchase_three_way_matches"].append(
            {
                **self.base,
                "vendor_invoice_id": row["id"],
                "purchase_order_id": order["id"],
                "currency": "INR",
                "ordered_amount": order["total_amount"],
                "received_amount": order["total_amount"],
                "invoiced_amount": subtotal,
                "lines": [
                    {
                        "lineNo": line["lineNo"],
                        "orderedQuantity": line["quantity"],
                        "acceptedQuantity": line["quantity"],
                        "invoicedQuantity": line["quantity"],
                    }
                    for line in order["lines"]
                ],
                "result": "match" if same else "price_mismatch",
                "computed_at": made,
            }
        )
        return row
