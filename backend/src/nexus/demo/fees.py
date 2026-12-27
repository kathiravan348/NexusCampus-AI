"""Invoices, payments and refunds of the last 24 months (M18, NEX-896).

Invoices are worked out by the product's own code. A home pays all its children's invoices of a term together, mostly
before the due date; some pay late, some in two parts, and a few still owe something from last year.
"""

import random
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

from nexus.demo.attendance import at, since
from nexus.demo.calendar import AcademicYear
from nexus.demo.college_life import HOSTEL, lives_in
from nexus.demo.fee_plans import BUS, DAYS_TO_PAY, PAISE, SHARES, FeePlans
from nexus.demo.institutions import Institution
from nexus.demo.people import Community, Home, Learner
from nexus.demo.structure import Row, Tables
from nexus.demo.transport import Ride
from nexus.modules.m18.billing import invoice_lines
from nexus.modules.m18.models import FeePlan

LATE, IN_TWO_PARTS, NEVER = 0.12, 0.05, 0.004
METHODS = {"upi": 46, "cash": 26, "bank_transfer": 15, "card": 8, "cheque": 5}
REFUNDS = (
    ("requested", "Paid the bus fee, but moved close to the school."),
    ("requested", "Book set returned unused."),
    ("approved", "Bus no longer needed from this month."),
    ("paid", "Book set returned unused."),
    ("paid", "Merit concession was given after the payment."),
    ("paid", "Paid once by UPI and once in cash."),
    ("rejected", "Asked for the term fee back after the term had ended."),
)


@dataclass
class Fees:
    plans: FeePlans
    invoices: list[Row] = field(default_factory=list)
    payments: list[Row] = field(default_factory=list)
    allocations: list[Row] = field(default_factory=list)
    refunds: list[Row] = field(default_factory=list)

    def tables(self) -> Tables:
        return [
            *self.plans.tables(),
            ("fee_invoices", self.invoices),
            ("fee_payments", self.payments),
            ("fee_payment_allocations", self.allocations),
            ("fee_refunds", self.refunds),
        ]


class _Office:
    def __init__(
        self,
        school: Institution,
        years: tuple[AcademicYear, ...],
        community: Community,
        rides: list[Ride],
        today: date,
        demo: Home,
    ) -> None:
        self.school, self.years, self.community, self.today, self.demo = school, years, community, today, demo
        self.random = random.Random(f"{school.key}:fees")  # noqa: S311
        self.riders = {(ride.learner.id, year) for ride in rides for year in ride.years}
        self.head = community.staff[0].id
        self.hostel = school.college.hostel if school.college else None
        self.base = {"tenant_id": school.tenant_id}
        self.plans = FeePlans(school, years, community)
        self.fees = Fees(self.plans)
        #: Invoices of each home and term, in the order in which the terms came.
        self.owed: dict[tuple[str, date], list[Row]] = defaultdict(list)

    def bill(self) -> None:
        start = since(self.years, self.today)
        for year in self.years:
            begin = 0
            for (term, issued, due), share in zip(self.plans.terms(year), SHARES, strict=True):
                if start <= issued <= self.today:
                    for learner in self.community.learners:
                        place = next((p for p in learner.places if p.year == year.index), None)
                        if place is None:
                            continue
                        codes = [place.level.code] + ([BUS] if (learner.id, year.index) in self.riders else [])
                        codes += [HOSTEL] if self.hostel and lives_in(self.hostel, learner) else []
                        for code in codes:
                            self.invoice(
                                learner, self.plans.plans[year.index, code], term, begin, begin + share, issued, due
                            )
                begin += share

    def invoice(
        self, learner: Learner, plan: FeePlan, term: str, begin: int, end: int, issued: date, due: date
    ) -> None:
        by_id = {head.id: head for head in self.plans.heads.values()}
        lines = invoice_lines(plan, by_id, begin, end, self.plans.given[learner.id + plan.id])
        number, made = len(self.fees.invoices) + 1, at(issued, 10, 0)
        row: Row = {
            "id": f"inv-{self.school.short}-{number:05d}",
            **self.base,
            "learner_id": learner.id,
            "invoice_number": f"INV-{number:06d}",
            "currency": "INR",
            "issued_on": issued,
            "due_on": due,
            "lines": [line.model_dump(by_alias=True, mode="json") for line in lines],
            "total": sum(line.amount - line.discount for line in lines),
            "paid": 0,
            "status": "issued",
            "created_at": made,
            "updated_at": made,
            "fee_plan_id": plan.id,
            "instalment_code": term,
        }
        self.fees.invoices.append(row)
        self.owed[learner.home.id, issued].append(row)

    def open_day(self, day: date) -> date:
        """The office takes money on school days only."""
        while not any(year.is_school_day(day) for year in self.years) and day < self.today:
            day += timedelta(1)
        return day

    def collect(self) -> None:
        homes = {home.id: home for home in self.community.homes}
        this_term = max(issued for _, issued in self.owed)
        taken: list[tuple[Any, Home, list[Row], int]] = []
        for (home_id, issued), invoices in self.owed.items():
            home, rng = homes[home_id], self.random
            total, due = sum(row["total"] for row in invoices), invoices[0]["due_on"]
            on_time = self.open_day(issued + timedelta(round(rng.triangular(1, DAYS_TO_PAY - 2, 24))))
            if home is self.demo:
                # The demo's parent has paid part of this term, so the page shows dues, a payment and a rest.
                parts = [(on_time, total // 2 if issued == this_term else total)]
            elif rng.random() < NEVER:
                parts = []
            elif rng.random() < LATE:
                parts = [(self.open_day(due + timedelta(rng.randint(2, 110))), total)]
            elif rng.random() < IN_TWO_PARTS:
                half = total // 2 // (500 * PAISE) * (500 * PAISE)
                parts = [(on_time, half), (self.open_day(due + timedelta(rng.randint(5, 60))), total - half)]
            else:
                parts = [(on_time, total)]
            for day, amount in parts:
                if day < self.today:
                    taken.append((at(day, rng.randint(9, 15), rng.randint(0, 59)), home, invoices, amount))
        # Receipts are numbered in the order in which the money came in.
        for when, home, invoices, amount in sorted(taken, key=lambda x: (x[0], x[2][0]["id"])):
            self.receive(when, home, invoices, amount)

    def receive(self, when: Any, home: Home, invoices: list[Row], amount: int) -> None:
        number = len(self.fees.payments) + 1
        payment = f"pay-{self.school.short}-{number:05d}"
        self.fees.payments.append(
            {
                "id": payment,
                **self.base,
                "invoice_ids": [row["id"] for row in invoices],
                "payer_person_id": home.guardians[0].id,
                "currency": "INR",
                "amount": amount,
                "method": self.random.choices(list(METHODS), list(METHODS.values()))[0],
                "receipt_number": f"R-{number:06d}",
                "received_at": when,
                "status": "succeeded",
            }
        )
        for row in invoices:
            part = min(amount, row["total"] - row["paid"])
            if part:
                amount -= part
                row["paid"] += part
                row["status"] = "paid" if row["paid"] == row["total"] else "part_paid"
                row["updated_at"] = when
                self.fees.allocations.append(
                    {"payment_id": payment, "invoice_id": row["id"], "tenant_id": self.school.tenant_id, "amount": part}
                )

    def refund(self) -> None:
        for (status, reason), payment in zip(REFUNDS, self.fees.payments[-10 * len(REFUNDS) :: 10], strict=False):
            asked = payment["received_at"] + timedelta(hours=2)
            decided = None if status == "requested" else asked + timedelta(hours=1)
            self.fees.refunds.append(
                {
                    "id": f"rfd-{self.school.short}-{len(self.fees.refunds) + 1:03d}",
                    **self.base,
                    "payment_id": payment["id"],
                    "amount": 1_500 * PAISE,
                    "reason": reason,
                    "status": status,
                    "decided_by_staff_profile_id": self.head if decided else None,
                    "decided_at": decided,
                    "created_at": asked,
                }
            )


def plan(
    school: Institution,
    years: tuple[AcademicYear, ...],
    community: Community,
    rides: list[Ride],
    today: date,
    demo: Home,
) -> Fees:
    """`demo` is the home of the parent who signs in."""
    office = _Office(school, years, community, rides, today, demo)
    office.bill()
    office.collect()
    office.refund()
    return office.fees
