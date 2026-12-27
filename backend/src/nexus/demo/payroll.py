"""Pay of the last 24 months (M48, NEX-910): structures, monthly runs, payslips, filings and bank files.

The rules are an example for India and marked as a demo; no expert has checked them (D176). Amounts are in paise."""

import hashlib
import random
from calendar import monthrange
from collections import defaultdict
from datetime import date, datetime, timedelta

from nexus.demo.attendance import at, since
from nexus.demo.calendar import AcademicYear, add_months
from nexus.demo.institutions import Institution
from nexus.demo.people import Community, Staff
from nexus.demo.staff_clock import StaffClock
from nexus.demo.structure import Row, Tables

PACK = "prp-demo-in-1"
RAISE = 0.06
DA, HRA, BASIC_SHARE = 0.20, 0.30, 0.5
PF, PF_WAGE, ESI, ESI_UP_TO, ESI_SCHOOL = 0.12, 15_000, 0.0075, 21_000, 0.0325
#: Half-yearly professional tax by the pay of six months, in rupees; taken in September and March.
TAX_MONTHS = (3, 9)
TAX = ((21_000, 0), (30_000, 135), (45_000, 315), (60_000, 690), (75_000, 1_025), (10**9, 1_250))
#: From this day on the pay of the month is worked out and waits for the principal.
WORKED_OUT_FROM = 20
FLAGS = (
    ("pay_jump", "warning", "gross", "Gross pay is much higher than in the month before."),
    ("missing_component", "info", "lines", "The travel allowance is missing in this payslip."),
)
CLEARED = "Checked with the office: the raise of the new year."


def _component(code: str, name: str, kind: str, basis: str, taxable: bool) -> Row:
    return {"code": code, "name": name, "kind": kind, "basis": basis, "taxable": taxable}


#: Country rules are shared by all institutions, so the loader writes them once and keeps them.
RULE_PACK: Row = {
    "id": PACK,
    "country_code": "IN",
    "version": 1,
    "effective_from": "2024-01-01",
    "effective_to": None,
    "source": "Example rules for the demo. Not checked by a payroll expert.",
    "demo": True,
    "components": [
        _component("BASIC", "Basic pay", "earning", "fixed", True),
        _component("DA", "Dearness allowance", "earning", "percent_of_basic", True),
        _component("HRA", "House rent allowance", "earning", "percent_of_basic", True),
        _component("TRAVEL", "Travel allowance", "earning", "fixed", True),
        _component("PF", "Provident fund", "deduction", "rule_pack", False),
        _component("ESI", "State insurance", "deduction", "rule_pack", False),
        _component("PTAX", "Professional tax", "deduction", "rule_pack", False),
        _component("PF_ER", "Provident fund, share of the school", "employer_cost", "rule_pack", False),
        _component("ESI_ER", "State insurance, share of the school", "employer_cost", "rule_pack", False),
    ],
}


def _parts(gross: int) -> dict[str, int]:
    """The earnings of a month in rupees; travel takes what the others leave."""
    basic = round(gross * BASIC_SHARE)
    parts = {"BASIC": basic, "DA": round(basic * DA), "HRA": round(basic * HRA)}
    return {**parts, "TRAVEL": gross - sum(parts.values())}


class Payroll:
    """`runs` holds the pay runs, oldest first; `employer` what the school pays on top of each, in paise."""

    def __init__(
        self,
        school: Institution,
        years: tuple[AcademicYear, ...],
        community: Community,
        clock: StaffClock,
        today: date,
    ) -> None:
        self.school, self.years, self.community, self.today = school, years, community, today
        self.absent, self.head = clock.absent, community.staff[0].id
        self.clerk = next(s for s in community.staff if s.job.role == "accounts").id
        self.rows: dict[str, list[Row]] = defaultdict(list)
        self.employer: dict[str, int] = {}
        rng = random.Random(f"{school.key}:pay")  # noqa: S311
        #: Rupees a month in the last year shown.
        self.pay = {s.id: round(rng.randint(*s.job.pay), -2) for s in community.everyone}
        for member in community.everyone:
            self.structures(member)
        month = since(years, today)
        while month <= today:
            self.month(month)
            month = add_months(month, 1)
        self.runs = self.rows["pay_runs"]
        self.flags()

    def gross(self, member: Staff, year: AcademicYear) -> int:
        return round(self.pay[member.id] / (1 + RAISE) ** (self.years[-1].index - year.index) / 100) * 100

    def structures(self, member: Staff) -> None:
        for year in self.years:
            begins = max(year.starts_on, member.started_on)
            ends = self.years[year.index + 1].starts_on if year is not self.years[-1] else date.max
            if begins >= ends or (member.left_on and member.left_on < begins):
                continue
            parts = _parts(self.gross(member, year))
            stamp = at(begins - timedelta(5), 14, 0)
            self.rows["salary_structures"].append(
                {
                    "id": f"{member.id.replace('rp-', 'sal-', 1)}-{year.starts_on.year}",
                    "tenant_id": self.school.tenant_id,
                    "staff_employment_id": member.id.replace("rp-", "emp-", 1),
                    "rule_pack_id": PACK,
                    "currency": "INR",
                    "effective_from": begins,
                    "lines": [
                        {"componentCode": "BASIC", "amount": parts["BASIC"] * 100},
                        {"componentCode": "DA", "percent": DA * 100},
                        {"componentCode": "HRA", "percent": HRA * 100},
                        {"componentCode": "TRAVEL", "amount": parts["TRAVEL"] * 100},
                        {"componentCode": "PF", "percent": PF * 100},
                        {"componentCode": "ESI", "percent": ESI * 100},
                    ],
                    "created_at": stamp,
                    "updated_at": stamp,
                }
            )

    def month(self, first: date) -> None:
        length = monthrange(first.year, first.month)[1]
        last = first.replace(day=length)
        run = f"pyr-{self.school.short}-{first:%Y-%m}"
        this_month = last >= self.today
        worked_out = not this_month or self.today.day >= WORKED_OUT_FROM
        done = at(min(last - timedelta(3), self.today), 16, 0)
        slips = [self.slip(one, run, first, last, done, this_month) for one in self.community.everyone if worked_out]
        slips = [slip for slip in slips if slip]
        gross, deductions = (sum(slip[name] for slip in slips) for name in ("gross", "deductions"))
        approved = None if this_month else at(last - timedelta(1), 17, 30)
        self.rows["payslips"] += slips
        self.rows["pay_runs"].append(
            {
                "id": run,
                "tenant_id": self.school.tenant_id,
                "institution_id": self.school.institution_id,
                "period_start": first,
                "period_end": last,
                "pay_date": last,
                "currency": "INR",
                "status": "paid" if approved else "calculated" if worked_out else "draft",
                "staff_count": len(slips),
                "gross_total": gross,
                "deduction_total": deductions,
                "net_total": gross - deductions,
                "approved_by_staff_profile_id": self.head if approved else None,
                "approved_at": approved,
                "created_at": at(first, 10, 0),
                "updated_at": at(last, 11, 0) if approved else max(done, at(first, 10, 0)),
            }
        )
        if approved:
            self.after(run, first, last, gross - deductions, len(slips))

    def slip(self, member: Staff, run: str, first: date, last: date, done: datetime, open_: bool) -> Row:
        """One payslip; an empty row for somebody who did not work here in that month."""
        begins, ends = max(first, member.started_on), min(last, member.left_on or last)
        if begins > ends:
            return {}
        year = next(y for y in reversed(self.years) if y.starts_on <= last)
        full, length = _parts(self.gross(member, year)), last.day
        unpaid = min(self.absent[member.id, first.year, first.month], (ends - begins).days)
        paid = (ends - begins).days + 1 - unpaid
        parts = {code: round(amount * paid / length) for code, amount in full.items()}
        gross = sum(parts.values())
        wage = min(PF_WAGE, parts["BASIC"] + parts["DA"])
        taken = {"PF": round(wage * PF), "ESI": round(gross * ESI) if sum(full.values()) <= ESI_UP_TO else 0}
        if first.month in TAX_MONTHS:
            taken["PTAX"] = next(tax for up_to, tax in TAX if sum(full.values()) * 6 <= up_to)
        self.employer[run] = self.employer.get(run, 0) + taken["PF"] * 100
        self.employer[run] += round(gross * ESI_SCHOOL) * 100 if taken["ESI"] else 0
        lines = [{"componentCode": code, "kind": "earning", "amount": x * 100} for code, x in parts.items()]
        lines += [{"componentCode": code, "kind": "deduction", "amount": x * 100} for code, x in taken.items() if x]
        return {
            "id": f"psl-{first:%Y-%m}-{member.id.removeprefix('rp-')}",
            "tenant_id": self.school.tenant_id,
            "pay_run_id": run,
            "staff_employment_id": member.id.replace("rp-", "emp-", 1),
            "currency": "INR",
            "lines": lines,
            "gross": gross * 100,
            "deductions": sum(taken.values()) * 100,
            "net": (gross - sum(taken.values())) * 100,
            "paid_days": paid,
            "loss_of_pay_days": unpaid,
            "bank_account_last4": None,
            "file": None,
            "published_at": None if open_ else at(last, 11, 0),
            "created_at": done,
        }

    def after(self, run: str, first: date, last: date, net: int, count: int) -> None:
        """The file for the bank on pay day, and the monthly returns by the 15th of the next month."""
        base = {"tenant_id": self.school.tenant_id}
        sent = at(last, 10, 30)
        self.rows["bank_payment_files"].append(
            {
                "id": run.replace("pyr-", "bpf-", 1),
                **base,
                "pay_run_id": run,
                "provider_key": "demo_bank",
                "format": "csv",
                "currency": "INR",
                "line_count": count,
                "total_amount": net,
                "sha256": hashlib.sha256(run.encode()).hexdigest(),
                "file": f"demo-salary-{first:%Y-%m}.csv",
                "status": "confirmed_paid",
                "downloaded_by_staff_profile_id": self.clerk,
                "downloaded_at": sent,
                "created_at": sent - timedelta(minutes=20),
                "updated_at": at(last, 16, 0),
            }
        )
        made = at(last + timedelta(6), 12, 0)
        handed_in = at(last + timedelta(11), 15, 0)
        if made.date() > self.today:
            return
        for kind in ("provident_fund", "state_insurance"):
            ready = handed_in.date() > self.today
            self.rows["statutory_filings"].append(
                {
                    "id": f"sfl-{self.school.short}-{first:%Y-%m}-{kind}",
                    **base,
                    "institution_id": self.school.institution_id,
                    "country_code": "IN",
                    "kind": kind,
                    "rule_pack_id": PACK,
                    "period_start": first,
                    "period_end": last,
                    "pay_run_ids": [run],
                    "status": "generated" if ready else "accepted",
                    "file": f"demo-{kind}-{first:%Y-%m}.txt",
                    "submitted_by_staff_profile_id": None if ready else self.clerk,
                    "submitted_at": None if ready else handed_in,
                    "external_reference": None if ready else f"DEMO-{kind[0].upper()}-{first:%Y%m}",
                    "rejection_note": None,
                    "created_at": made,
                    "updated_at": made if ready else handed_in,
                }
            )

    def flags(self) -> None:
        """Hints on payslips: two wait in this month's run, those of the first month of a year were looked at."""
        slips: dict[str, list[Row]] = defaultdict(list)
        for slip in self.rows["payslips"]:
            slips[slip["pay_run_id"]].append(slip)
        first = {f"{year.starts_on:%Y-%m}" for year in self.years}
        for run in self.runs:
            open_ = run["status"] == "calculated"
            if not slips[run["id"]] or not (open_ or run["id"][-7:] in first):
                continue
            for n, (kind, severity, name, detail) in enumerate(FLAGS):
                slip = slips[run["id"]][(17 + 31 * n) % len(slips[run["id"]])]
                looked_at = None if open_ else slip["created_at"] + timedelta(hours=2)
                self.rows["payroll_anomaly_flags"].append(
                    {
                        "id": f"paf-{run['id'].removeprefix('pyr-')}-{n + 1}",
                        "tenant_id": self.school.tenant_id,
                        "pay_run_id": run["id"],
                        "payslip_id": slip["id"],
                        "ai_generated": True,
                        "kind": kind,
                        "severity": severity,
                        "reasons": [{"field": name, "detail": detail}],
                        "resolution": "open" if open_ else "dismissed",
                        "resolved_by_staff_profile_id": None if open_ else self.clerk,
                        "resolved_at": looked_at,
                        "resolution_note": None if open_ else CLEARED,
                        "created_at": slip["created_at"],
                    }
                )

    def tables(self) -> Tables:
        names = ("salary_structures", "pay_runs", "payslips", "statutory_filings", "bank_payment_files")
        return [(name, self.rows[name]) for name in (*names, "payroll_anomaly_flags")]
