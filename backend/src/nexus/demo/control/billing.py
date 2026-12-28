"""Two years of invoices, payments, credit notes and reminders of the Nexus Control demo (NEX-926)."""

import random
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

from nexus.demo.calendar import add_months
from nexus.demo.control.customers import Rows, stamp
from nexus.demo.control.plans import BEHIND, CATALOGUE, CUSTOMERS, MESSAGING, MESSAGING_MONTHS, Customer, price, tax

LATE = 0.15
#: Days until a bill is due, by how often the customer pays.
DAYS = {"monthly": 15, "annual": 30}
#: Banks allow no more than one lakh by UPI; above it the offices use a transfer.
UPI_LIMIT = 100_000_00
CREDITED_LEARNERS = 60


@dataclass(frozen=True)
class Bill:
    customer: Customer
    issued: date
    due: date
    lines: tuple[tuple[str, str, int, int], ...]

    @property
    def total(self) -> int:
        amount = sum(line[3] for line in self.lines)
        return amount + tax(amount)


def _line(item: str, learners: int, months: int, span: str) -> tuple[str, str, int, int]:
    name = CATALOGUE[item]["name"]
    if CATALOGUE[item]["unit"] == "flat_month":
        return item, f"{name}, {span}", months, price(item) * months
    return item, f"{name}, {learners:,} learners, {span}", learners * months, price(item) * learners * months


def bills(customer: Customer, today: date) -> list[Bill]:
    years = customer.years(today)
    wait = timedelta(DAYS[customer.period])
    found = []
    if customer.period == "annual":
        for year in years:
            extra = [MESSAGING] if customer.messaging and year.index == 0 else []
            lines = tuple(_line(item, year.learners, 12, "12 months") for item in (*customer.items, *extra))
            found.append(Bill(customer, year.starts_on, year.starts_on + wait, lines))
        return found
    month = years[0].starts_on
    while month <= today:
        learners = next(year.learners for year in reversed(years) if year.starts_on <= month)
        span = f"{month:%B %Y}"
        lines = tuple(_line(item, learners, 1, span) for item in customer.items)
        found.append(Bill(customer, month, month + wait, lines))
        month = add_months(month, 1)
    return found


def _paid_on(bill: Bill, today: date, rng: random.Random) -> date | None:
    """The day the money came; None while a bill is open or overdue. Only one customer lets a bill pass its day."""
    if rng.random() < LATE:
        day = bill.due + timedelta(rng.randint(2, 20))
    else:
        day = bill.due - timedelta(rng.randint(0, min(12, (bill.due - bill.issued).days - 1)))
    if bill.due < today:
        return min(day, today - timedelta(1))
    return day if day < today and not bill.customer.just_renewed else None


def _payments(number: int, invoice: dict[str, Any], day: date, rng: random.Random) -> list[dict[str, Any]]:
    total = invoice["total_minor"]
    method = rng.choice(("bank_transfer", "netbanking") if total > UPI_LIMIT else ("upi", "upi", "card", "netbanking"))
    hour, minute = rng.randint(10, 16), rng.randint(20, 59)
    by_bank = method == "bank_transfer"
    paid = {
        "id": f"pay-tn-{number:04d}",
        "invoice_id": invoice["id"],
        "amount_minor": total,
        "currency": "INR",
        "method": method,
        "gateway": "manual" if by_bank else "razorpay",
        "gateway_ref": f"NEFT-DEMO-{number:05d}" if by_bank else f"pay_DEMO{number:08d}",
        "status": "succeeded",
        "created_at": stamp(day, hour, minute),
    }
    if by_bank or rng.random() > 0.1:
        return [paid]
    failed = {**paid, "id": f"{paid['id']}-first", "gateway_ref": f"pay_DEMOx{number:07d}", "status": "failed"}
    return [{**failed, "created_at": stamp(day, hour, minute - 15)}, paid]


def _credit_notes(invoices: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """A year billed for more learners than came, and a service that was ended early."""
    first = {c.key: next(row for row in invoices if row["account_id"] == c.id) for c in CUSTOMERS}
    wings = next(c for c in CUSTOMERS if c.key == "wings")
    messaging = next(c for c in CUSTOMERS if c.messaging)
    fewer = wings.monthly(CREDITED_LEARNERS) * 12
    unused = price(MESSAGING) * (12 - MESSAGING_MONTHS)
    rows = [
        (first["wings"], fewer, f"{CREDITED_LEARNERS} learners fewer than billed after the admissions closed.", 70),
        (first[messaging.key], unused, "SMS and WhatsApp bundle ended after six months; the rest is given back.", 185),
    ]
    notes = [
        (date.fromisoformat(invoice["issue_date"]) + timedelta(days), invoice["id"], amount + tax(amount), reason)
        for invoice, amount, reason, days in rows
    ]
    return [
        {
            "id": f"cn-tn-{n}",
            "invoice_id": invoice_id,
            "number": f"CN-{day.year}-{n:03d}",
            "amount_minor": amount,
            "currency": "INR",
            "reason": reason,
            "issued_at": stamp(day),
        }
        for n, (day, invoice_id, amount, reason) in enumerate(sorted(notes), 1)
    ]


def rows(today: date) -> Rows:
    rng = random.Random("control:billing")  # noqa: S311  (not a secret: the same bills on each run)
    everything = sorted(
        (bill for customer in CUSTOMERS for bill in bills(customer, today)), key=lambda b: (b.issued, b.customer.key)
    )
    unpaid = {b.issued for b in [b for b in everything if b.customer.key == BEHIND and b.due < today][-2:]}
    invoices: list[dict[str, Any]] = []
    payments: list[dict[str, Any]] = []
    in_year: dict[int, int] = {}
    for number, bill in enumerate(everything, 1):
        in_year[bill.issued.year] = in_year.get(bill.issued.year, 0) + 1
        paid_on = _paid_on(bill, today, rng)
        if bill.customer.key == BEHIND and bill.issued >= min(unpaid):
            paid_on = None
        subtotal = sum(line[3] for line in bill.lines)
        invoice = {
            "id": f"inv-tn-{number:04d}",
            "account_id": bill.customer.id,
            "number": f"INV-{bill.issued.year}-{in_year[bill.issued.year]:05d}",
            "status": "paid" if paid_on else "overdue" if bill.due < today else "open",
            "issue_date": bill.issued.isoformat(),
            "due_date": bill.due.isoformat(),
            "currency": "INR",
            "tax_scheme": "gst",
            "lines": [
                {"description": text, "item_id": item, "quantity": quantity, "amount_minor": amount}
                for item, text, quantity, amount in bill.lines
            ],
            "subtotal_minor": subtotal,
            "tax_minor": tax(subtotal),
            "total_minor": bill.total,
            "paid_at": None,
        }
        if paid_on:
            made = _payments(number, invoice, paid_on, rng)
            payments += made
            invoice["paid_at"] = made[-1]["created_at"]
        invoices.append(invoice)
    return {
        "invoices": invoices,
        "payments": payments,
        "credit_notes": _credit_notes(invoices),
        "dunning": [_reminder(customer, invoices, today) for customer in CUSTOMERS],
    }


def _reminder(customer: Customer, invoices: list[dict[str, Any]], today: date) -> dict[str, Any]:
    late = [row for row in invoices if row["account_id"] == customer.id and row["status"] == "overdue"]
    return {
        "account_id": customer.id,
        "stage": "reminder_2" if late else "none",
        "overdue_minor": sum(row["total_minor"] for row in late),
        "currency": "INR",
        "next_step_at": stamp(today + timedelta(4), 9) if late else None,
    }
