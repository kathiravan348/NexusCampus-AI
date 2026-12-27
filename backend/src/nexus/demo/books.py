"""The accounts (M19, NEX-919): each entry comes from fees, pay, purchases or bills of the demo, so all figures agree.
The financial year runs from April to March, as in India. The first one starts when the school began with NexusCampus.
"""

import random
from collections import defaultdict
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from nexus.demo.attendance import at, since
from nexus.demo.calendar import AcademicYear, add_months
from nexus.demo.chart import (
    BANK,
    CASH,
    CHART,
    EQUIPMENT,
    FUND,
    GIVEN_BACK,
    INTEREST,
    LAND,
    LOAN,
    OWED,
    RESULT,
    SALARIES,
    SCHOOL_SHARE,
    TO_PAY,
    WEAR,
    WITHHELD,
    WORN,
)
from nexus.demo.duty import Duty
from nexus.demo.fees import Fees
from nexus.demo.house_plan import HousePlan
from nexus.demo.institutions import Institution
from nexus.demo.payroll import Payroll
from nexus.demo.structure import Row, Tables, year_id
from nexus.demo.things import Things, worn
from nexus.demo.vendor_bills import PAISE, VendorBills

INTEREST_A_YEAR = 0.095
#: The office brings the cash to the bank when it holds more than this, in rupees, and keeps a small rest.
FULL, KEPT = 40_000, 5_000
CLOSED_AFTER = 60  # days after its end


@dataclass(frozen=True)
class Entry:
    day: date
    text: str
    source: str
    #: Account → paise; above 0 is debit, below 0 is credit.
    sums: dict[str, int]
    #: Of opening balances only.
    opens: str | None = None
    made: datetime | None = None


class Books:
    def __init__(
        self,
        school: Institution,
        plan: HousePlan,
        years: tuple[AcademicYear, ...],
        duty: Duty,
        today: date,
        *,
        fees: Fees,
        payroll: Payroll,
        bought: VendorBills,
        things: Things,
        takings: Mapping[date, Mapping[str, int]],
    ) -> None:
        self.school, self.plan, self.years, self.duty, self.today = school, plan, years, duty, today
        self.fees, self.payroll, self.bought, self.things = fees, payroll, bought, things
        self.random = random.Random(f"{school.key}:books")  # noqa: S311
        self.opened = since(years, today)
        self.heads = {code: f"40{n}0" for n, code in enumerate(school.fee_heads, 1)}
        self.entries: list[Entry] = []
        self.periods = self._periods()
        self.fee_income()
        self.fee_money()
        self.pay()
        self.bills()
        for day, taken in takings.items():
            self.add(day, "Campus cards, canteen, shop and trips", "manual", {**taken})
        self.others()
        self.balances = self.close_years()

    def add(self, day: date, text: str, source: str, sums: dict[str, int]) -> None:
        if self.opened <= day < self.today:
            self.entries.append(Entry(day, text, source, {account: x for account, x in sums.items() if x}))

    def _periods(self) -> list[tuple[str, date, date]]:
        found, start = [], self.opened
        while start <= self.today:
            end = date(start.year + (start.month >= 4), 3, 31)
            whole = (start.month, start.day) == (4, 1)
            name = f"{start.year}-{end.year % 100:02d}" if whole else f"{start:%b %Y} to {end:%b %Y}"
            found.append((name, start, end))
            start = end + timedelta(1)
        return found

    def fee_income(self) -> None:
        kind = {head.id: code for code, head in self.fees.plans.heads.items()}
        by_day: dict[date, dict[str, int]] = defaultdict(lambda: defaultdict(int))
        for row in self.fees.invoices:
            for line in row["lines"]:
                by_day[row["issued_on"]][self.heads[kind[line["feeHeadId"]]]] -= line["amount"] - line["discount"]
        for day, sums in by_day.items():
            self.add(day, "Fee invoices of the term", "fees", {OWED: -sum(sums.values()), **sums})

    def fee_money(self) -> None:
        by_day: dict[date, dict[str, int]] = defaultdict(lambda: defaultdict(int))
        for row in self.fees.payments:
            by_day[row["received_at"].date()][CASH if row["method"] == "cash" else BANK] += row["amount"]
        held = self.plan.cash * PAISE
        for day in sorted(by_day):
            sums = by_day[day]
            self.add(day, "Fees received", "fees", {**sums, OWED: -sum(sums.values())})
            held += sums.get(CASH, 0)
            brought = held - KEPT * PAISE
            if held > FULL * PAISE and self.duty.past(day):
                self.add(day, "Cash brought to the bank", "manual", {BANK: brought, CASH: -brought})
                held -= brought
        for row in self.fees.refunds:
            if row["status"] == "paid":
                day = row["decided_at"].date()
                self.add(day, "Fee paid back", "fees", {GIVEN_BACK: row["amount"], BANK: -row["amount"]})

    def pay(self) -> None:
        for run in self.payroll.runs:
            if run["status"] != "paid":
                continue
            first, share = run["period_start"], self.payroll.employer[run["id"]]
            self.add(
                run["pay_date"],
                f"Salaries, {first:%B %Y}",
                "payroll",
                {
                    SALARIES: run["gross_total"],
                    SCHOOL_SHARE: share,
                    BANK: -run["net_total"],
                    WITHHELD: -run["deduction_total"] - share,
                },
            )
            handed_over = self.duty.workday(run["pay_date"] + timedelta(11))
            total = run["deduction_total"] + share
            text = f"Provident fund, insurance and tax, {first:%B %Y}"
            self.add(handed_over, text, "payroll", {WITHHELD: total, BANK: -total})

    def bills(self) -> None:
        for one in self.bought.accepted:
            self.add(
                one.day, f"Bill, {one.vendor}, {one.order}", "manual", {one.account: one.amount, TO_PAY: -one.amount}
            )
        for one in self.bought.paid:
            self.add(one.day, f"Paid, {one.vendor}, {one.order}", "manual", {TO_PAY: one.amount, BANK: -one.amount})
        month, left = self.opened, self.plan.loan * PAISE
        while month <= self.today:
            for bill in self.plan.bills:
                if not bill.months or month.month in bill.months:
                    amount = round(self.random.randint(bill.low, bill.high), -1) * PAISE
                    day = self.duty.workday(month.replace(day=bill.day))
                    self.add(day, bill.text, "manual", {bill.account: amount, BANK: -amount})
            part, interest = min(left, self.plan.loan_part * PAISE), round(left * INTEREST_A_YEAR / 12)
            day = self.duty.workday(month.replace(day=7))
            self.add(day, "Loan, part of the month", "manual", {LOAN: part, INTEREST: interest, BANK: -part - interest})
            left -= part
            month = add_months(month, 1)

    def others(self) -> None:
        """The wear of each year on its last day. What was given away leaves the books, and its rest value is lost."""
        for _, start, end in self.periods:
            lost = 0
            for row in self.things.rows["assets"]:
                gone, before = row["disposed_on"], worn(row, start - timedelta(1))
                if gone is None or gone > end:
                    lost += worn(row, end) - before
                elif gone >= start:
                    cost = row["purchase_cost"]
                    sums = {WEAR: before, WORN: cost - before, EQUIPMENT: -cost}
                    self.add(gone, f"Given away, {row['tag']}", "manual", sums)
            self.add(end, "Wear of the year", "manual", {WORN: lost, WEAR: -lost})

    def first_balances(self) -> dict[str, int]:
        owned: dict[str, int] = defaultdict(int)
        for row in self.things.rows["assets"]:
            if row["purchased_on"] < self.opened <= (row["disposed_on"] or self.opened):
                owned[LAND if row["category"] == "building" else EQUIPMENT] += row["purchase_cost"]
                owned[WEAR] -= worn(row, self.opened - timedelta(1))
        plan = self.plan
        owned |= {CASH: plan.cash * PAISE, BANK: plan.bank * PAISE, LOAN: -plan.loan * PAISE}
        return {**owned, FUND: -sum(owned.values())}

    def close_years(self) -> dict[str, int]:
        """Opens the first year, closes those that ended, and carries their balances on. Returns those of today."""
        kinds = {code: kind for code, _, kind, _ in self.chart()}
        carried, made = self.first_balances(), at(self.opened, 10, 0)
        self.rows: list[Row] = []
        for name, start, end in self.periods:
            id_ = f"fy-{self.school.short}-{start.year}-{start.month:02d}"
            shut = self.duty.workday(end + timedelta(CLOSED_AFTER))
            closed = at(shut, 12, 0) if self.duty.past(shut) else None
            if carried:
                self.entries.append(Entry(start, f"OPENING {name}", "manual", carried, id_, made))
            self.rows.append(
                {
                    "id": id_,
                    "tenant_id": self.school.tenant_id,
                    "institution_id": self.school.institution_id,
                    "name": name,
                    "starts_on": start,
                    "ends_on": end,
                    "status": "closed" if closed else "open",
                    "closed_at": closed,
                    "created_at": at(max(self.opened, start - timedelta(20)), 9, 0),
                    "updated_at": closed or at(max(self.opened, start - timedelta(20)), 9, 0),
                }
            )
            sums: dict[str, int] = defaultdict(int)
            for entry in self.entries:
                if start <= entry.day <= end:
                    for account, amount in entry.sums.items():
                        sums[account] += amount
            result = sum(x for account, x in sums.items() if kinds[account] in ("income", "expense"))
            kept = {account: x for account, x in sums.items() if kinds[account] not in ("income", "expense")}
            kept[RESULT] = kept.get(RESULT, 0) + result
            carried, made = ({a: x for a, x in kept.items() if x}, closed) if closed else ({}, at(end, 9, 0))
        return dict(sums)

    def chart(self) -> list[tuple[str, str, str, str]]:
        fees = [(self.heads[code], name, "income", "4000") for code, name in self.school.fee_heads.items()]
        return sorted([*CHART, *fees])

    def account_id(self, code: str) -> str:
        return f"acc-{self.school.short}-{code}"

    def tables(self) -> Tables:
        base: Row = {"tenant_id": self.school.tenant_id, "institution_id": self.school.institution_id}
        accounts = [
            {
                "id": self.account_id(code),
                **base,
                "code": code,
                "name": name,
                "kind": kind,
                "parent_id": self.account_id(parent) if parent else None,
                "active": True,
            }
            for code, name, kind, parent in self.chart()
        ]
        order = sorted(self.entries, key=lambda x: (x.day, x.opens is None))
        entries = [
            {
                "id": f"je-{self.school.short}-{n:05d}",
                **base,
                "posted_on": one.day,
                "reference": (one.text if one.opens else f"{n:05d} {one.text}")[:60],
                "currency": "INR",
                "lines": [
                    {"accountId": self.account_id(code), "debit": max(x, 0), "credit": max(-x, 0)}
                    for code, x in one.sums.items()
                ],
                "source": one.source,
                "created_at": one.made or at(one.day, 17, 30),
                "opening_year_id": one.opens,
            }
            for n, one in enumerate(order, 1)
        ]
        return [
            ("ledger_accounts", accounts),
            ("financial_years", [{**row, "status": "open", "closed_at": None} for row in self.rows]),
            ("journal_entries", entries),
            ("budgets", [self.budget(year, base) for year in self.years]),
        ]

    def budget(self, year: AcademicYear, base: Row) -> Row:
        """This year's plan is approved; those of the years before were a little lower and are closed."""
        back = self.years[-1].index - year.index
        income: dict[str, int] = defaultdict(int)
        for level in self.school.levels:
            for head, rupees in self.school.fees[level.code].items():
                income[self.heads[head]] += rupees * level.size * len(level.sections)
        if self.school.buses.lines:
            income[self.heads["BUS"]] = self.school.buses.fee * round(self.school.learners * 0.17)
        planned = {**{code: x * 0.95 for code, x in income.items()}, **self.plan.budget}
        made = at(max(self.opened, year.starts_on - timedelta(45)), 11, 0)
        return {
            "id": f"bud-{self.school.short}-{year.starts_on.year}",
            **base,
            "academic_year_id": year_id(self.school, year),
            "currency": "INR",
            "lines": [
                {"accountId": self.account_id(code), "amount": int(round(x / 1.06**back, -3)) * PAISE}
                for code, x in sorted(planned.items())
            ],
            "status": "closed" if back else "approved",
            "created_at": made,
            "updated_at": made + timedelta(12),
        }
