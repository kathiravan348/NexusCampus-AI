"""What the school asks for: kinds of fees, a plan for each class and year, and who pays less (M18, NEX-896)."""

import random
from collections import defaultdict
from datetime import date, timedelta
from typing import Any

from nexus.demo.attendance import at
from nexus.demo.calendar import AcademicYear
from nexus.demo.college_life import HOSTEL
from nexus.demo.institutions import Institution
from nexus.demo.people import Community
from nexus.demo.structure import Row, Tables, program_id, year_id
from nexus.modules.m18.models import Concession, FeeHead, FeePlan

PAISE = 100
DAYS_TO_PAY = 30
SHARES = (4_000, 3_000, 3_000)
#: What a yearly tuition fee was lower, for each year back.
CHEAPER_BEFORE = 1_000
BUS = "BUS"
#: Kind of concession, its share of the fee in basis points, how many learners get it, and why.
GIVEN = (
    ("merit", 1_500, 0.03, "Among the first three of the class in last year's annual examination."),
    ("need_based", 2_500, 0.02, "Family income is low; papers seen by the office."),
)
SIBLING = ("sibling", 1_000, "Younger brother or sister at the school.")


class FeePlans:
    def __init__(self, school: Institution, years: tuple[AcademicYear, ...], community: Community) -> None:
        self.school, self.years, self.community = school, years, community
        self.random = random.Random(f"{school.key}:concessions")  # noqa: S311
        self.approver = community.staff[0].id
        self.rows: dict[str, list[Row]] = {"fee_heads": [], "fee_plans": [], "concessions": []}
        self.heads = {
            code: FeeHead(id=f"fhd-{school.short}-{code}".lower(), name=name, tax_rate_basis_points=0)
            for code, name in school.fee_heads.items()
        }
        self.plans: dict[tuple[int, str], FeePlan] = {}
        self.given: dict[str, list[Concession]] = defaultdict(list)
        self._setup()
        self._concessions()

    def tables(self) -> Tables:
        return list(self.rows.items())

    def terms(self, year: AcademicYear) -> list[tuple[str, date, date]]:
        """Name, day of the invoices and last day to pay of each term."""
        made = []
        for number, term in enumerate(year.terms, 1):
            first = next(day for day in year.school_days() if day >= term.starts_on)
            made.append((f"T{number}", first, first + timedelta(DAYS_TO_PAY)))
        return made

    def _setup(self) -> None:
        opened = at(self.years[0].starts_on, 9, 0)
        self.rows["fee_heads"] = [
            {
                "id": head.id,
                "tenant_id": self.school.tenant_id,
                "institution_id": self.school.institution_id,
                "code": code,
                "name": head.name,
                "tax_rate_basis_points": 0,
                "refundable": code in (BUS, HOSTEL),
                "active": True,
            }
            for code, head in self.heads.items()
        ]
        for year in self.years:
            back = self.years[-1].index - year.index
            for level in self.school.levels:
                amounts = dict(self.school.fees[level.code])
                amounts[next(iter(amounts))] -= back * CHEAPER_BEFORE
                self._plan(year, level.code, f"{level.name}, {year.label}", amounts, opened, level.program)
            if self.school.buses.lines:
                self._plan(year, BUS, f"School bus, {year.label}", {BUS: self.school.buses.fee}, opened)
            if self.school.college and self.school.college.hostel:
                self._plan(
                    year, HOSTEL, f"Hostel and food, {year.label}", {HOSTEL: self.school.college.hostel.fee}, opened
                )

    def _plan(
        self,
        year: AcademicYear,
        code: str,
        name: str,
        amounts: dict[str, int],
        opened: Any,
        program: str | None = None,
    ) -> None:
        row = {
            "id": f"fpl-{self.school.short}-{year.starts_on.year}-{code}".lower(),
            "tenant_id": self.school.tenant_id,
            "institution_id": self.school.institution_id,
            "academic_year_id": year_id(self.school, year),
            "program_id": program_id(self.school, program) if program else None,
            "year_level_id": f"ylv-{self.school.short}-{code}".lower() if program else None,
            "name": name,
            "currency": "INR",
            "lines": [{"feeHeadId": self.heads[head].id, "amount": rupees * PAISE} for head, rupees in amounts.items()],
            "instalments": [
                {"code": term, "dueOn": due.isoformat(), "sharePercentBasisPoints": share}
                for (term, _, due), share in zip(self.terms(year), SHARES, strict=True)
            ],
            "created_at": opened,
            "updated_at": opened,
        }
        self.rows["fee_plans"].append(row)
        self.plans[year.index, code] = FeePlan(id=row["id"], lines=row["lines"])

    def _concessions(self) -> None:
        """A younger child of a home pays less; some others do because of good marks or a low income."""
        for learner in self.community.learners:
            for place in learner.places:
                year = self.years[place.year]
                here = [x for x in learner.home.children if any(p.year == place.year for p in x.places)]
                if min(here, key=lambda x: x.born) is not learner:
                    kind, value, reason = SIBLING
                else:
                    draw, found = self.random.random(), None
                    for kind, value, share, reason in GIVEN:
                        if 0 <= draw < share:
                            found = kind, value, reason
                        draw -= share
                    if not found:
                        continue
                    kind, value, reason = found
                plan = self.plans[place.year, place.level.code]
                self.rows["concessions"].append(
                    {
                        "id": f"con-{self.school.short}-{len(self.rows['concessions']) + 1:05d}",
                        "tenant_id": self.school.tenant_id,
                        "learner_id": learner.id,
                        "fee_plan_id": plan.id,
                        "kind": kind,
                        "mode": "percent",
                        "value": value,
                        "reason": reason,
                        "approved_by_staff_profile_id": self.approver,
                        "valid_from": year.starts_on,
                        "valid_to": year.ends_on,
                        "created_at": at(year.starts_on, 9, 30),
                    }
                )
                self.given[learner.id + plan.id].append(Concession(mode="percent", value=value))
        self.rows["concessions"].sort(key=lambda row: (row["created_at"], row["id"]))
