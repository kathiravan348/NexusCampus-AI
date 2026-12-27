"""Things and money of one institution, worked out in the order in which each needs the other (NEX-919)."""

from collections.abc import Mapping
from datetime import date

from sqlalchemy import Connection, text

from nexus.demo.attendance import since
from nexus.demo.books import Books
from nexus.demo.calendar import AcademicYear
from nexus.demo.duty import Duty
from nexus.demo.fees import Fees
from nexus.demo.institutions import Institution
from nexus.demo.payroll import Payroll
from nexus.demo.people import Community
from nexus.demo.purchasing import Purchasing
from nexus.demo.stock import Stock
from nexus.demo.structure import Tables
from nexus.demo.things import Things, wants
from nexus.demo.upkeep import Upkeep


class House:
    def __init__(
        self,
        school: Institution,
        years: tuple[AcademicYear, ...],
        community: Community,
        fees: Fees,
        payroll: Payroll,
        today: date,
        takings: Mapping[date, Mapping[str, int]] | None = None,
    ) -> None:
        plan, duty = school.house, Duty(years, community, today)
        self.purchasing = Purchasing(school, plan, duty, since(years, today))
        self.stock = Stock(school, plan, years, duty, self.purchasing, today, wants(plan, today))
        self.things = Things(school, plan, years, duty, self.stock.bought, today)
        self.upkeep = Upkeep(school, plan, years, duty, self.things, today)
        self.books = Books(
            school,
            plan,
            years,
            duty,
            today,
            fees=fees,
            payroll=payroll,
            bought=self.purchasing.bills,
            things=self.things,
            takings=takings or {},
        )

    def tables(self) -> Tables:
        stock, first = self.stock.tables(), ("inventory_stores", "stock_items")
        return [
            *(table for table in stock if table[0] in first),
            *self.things.tables(),
            *self.purchasing.tables(),
            *(table for table in stock if table[0] not in first),
            *self.upkeep.tables(),
            *self.books.tables(),
        ]

    def close_years(self, conn: Connection) -> None:
        """No entry may go into a closed year, so the years are closed after all entries are in."""
        for row in self.books.rows:
            if row["closed_at"]:
                conn.execute(
                    text("UPDATE financial_years SET status = 'closed', closed_at = :d, updated_at = :d WHERE id = :i"),
                    {"d": row["closed_at"], "i": row["id"]},
                )
