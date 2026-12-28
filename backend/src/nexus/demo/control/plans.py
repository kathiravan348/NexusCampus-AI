"""What each institution buys, since when, and what it costs (NEX-925). Prices come from the price list of Nexus
Control (`control_fixtures.json`); which plan an institution has is invented."""

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any, Literal

from nexus.control.seed import load_fixtures
from nexus.demo.calendar import add_months, add_years
from nexus.demo.institutions import Institution
from nexus.demo.run import INSTITUTIONS

STARTER, STANDARD, ENTERPRISE, AI_PLUS = "cat-starter", "cat-standard", "cat-enterprise", "cat-ai-plus"
#: Bought by one customer for the first year and ended after some months.
MESSAGING, MESSAGING_MONTHS = "cat-messaging", 6
#: This customer has two bills it did not pay in time.
BEHIND = "nursing"
CATALOGUE: dict[str, dict[str, Any]] = {item["id"]: item for item in load_fixtures().catalogue}
#: Each year of a customer brings about this share more learners.
GROWTH = 0.05
SLA = {STARTER: "standard", STANDARD: "priority", ENTERPRISE: "enterprise"}


def price(item: str) -> int:
    """Paise in India, without tax."""
    return int(next(p["amountMinor"] for p in CATALOGUE[item]["prices"] if p["country"] == "IN"))


def tax(amount: int) -> int:
    rate: float = next(p["taxRatePct"] for p in CATALOGUE[STANDARD]["prices"] if p["country"] == "IN")
    return round(amount * rate / 100)


@dataclass(frozen=True)
class ContractYear:
    index: int
    starts_on: date
    ends_on: date
    learners: int


@dataclass(frozen=True)
class Customer:
    key: str
    plan: str
    period: Literal["monthly", "annual"]
    #: Full months since the first contract began.
    months: int
    health: int
    addons: tuple[str, ...] = ()
    #: Its contract was renewed ten days ago, so the newest invoice is still open.
    just_renewed: bool = False
    #: Had the messaging bundle in its first year.
    messaging: bool = False

    @property
    def school(self) -> Institution:
        return INSTITUTIONS[self.key]

    @property
    def id(self) -> str:
        return f"acc-tn-{self.key}"

    @property
    def items(self) -> tuple[str, ...]:
        return (self.plan, *self.addons)

    def since(self, today: date) -> date:
        if self.just_renewed:
            return add_years(today - timedelta(10), -(self.months // 12))
        return add_months(today, -self.months)

    def years(self, today: date) -> list[ContractYear]:
        """Every contract year that has begun, the oldest first."""
        first = self.since(today)
        starts = [first]
        while add_years(first, len(starts)) <= today:
            starts.append(add_years(first, len(starts)))
        return [
            ContractYear(
                index,
                start,
                add_years(first, index + 1) - timedelta(1),
                round(self.school.learners * (1 - GROWTH * (len(starts) - 1 - index))),
            )
            for index, start in enumerate(starts)
        ]

    def monthly(self, learners: int) -> int:
        """Paise a month for this many learners, without tax."""
        return sum(price(item) for item in self.items) * learners


CUSTOMERS = (
    Customer("nursery", STARTER, "monthly", 26, 84),
    Customer("matric", STANDARD, "annual", 29, 91),
    Customer("cbse", STANDARD, "annual", 30, 82),
    Customer("wings", ENTERPRISE, "annual", 27, 88),
    Customer("polytechnic", STANDARD, "monthly", 25, 73),
    Customer("arts", STANDARD, "annual", 24, 78, just_renewed=True, messaging=True),
    Customer("engineering", STANDARD, "annual", 28, 86, (AI_PLUS,)),
    Customer("nursing", STANDARD, "monthly", 24, 44),
    Customer("academy", STANDARD, "monthly", 26, 80, (AI_PLUS,)),
    Customer("university", ENTERPRISE, "annual", 25, 90),
)


@dataclass(frozen=True)
class Lead:
    key: str
    name: str
    type: str
    learners: int
    plan: str
    stage: Literal["qualify", "proposal", "negotiation"]
    days_ago: int


#: Schools that have only asked so far. The names are invented.
LEADS = (
    Lead("pachaimalai", "Pachaimalai Kural Matriculation School", "k12", 950, STANDARD, "negotiation", 48),
    Lead("bhavani", "Bhavani Thumbi Nursery", "ey", 90, STARTER, "proposal", 20),
    Lead("noyyal", "Noyyal Saaral College of Arts", "he", 2200, STANDARD, "qualify", 6),
)
