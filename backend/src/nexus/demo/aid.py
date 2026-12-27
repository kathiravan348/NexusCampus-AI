"""Help with the fees from outside (M87, NEX-912). Sponsors pay the families by bank, so the accounts of the school do
not show it."""

from datetime import date, timedelta

from nexus.demo.attendance import at
from nexus.demo.calendar import AcademicYear
from nexus.demo.kit import RUPEE, Kit, stamp
from nexus.demo.people import Learner
from nexus.demo.structure import Tables, year_id

SPONSORS = (("trust", "Kaveri Education Trust (demo)", "ngo"), ("mill", "Thendral Mills community fund (demo)", "csr"),
            ("alumni", "Former students' circle (demo)", "donor"))  # fmt: skip
#: Code, name, sponsor, kind, rupees each, looks at the income.
PROGRAMMES = (
    ("NEED", "Help with fees", "trust", "need_based", 12_000, True),
    ("MERIT", "Best in the class", "mill", "merit", 8_000, False),
    ("SPORT", "Sports support", "alumni", "sports", 5_000, False),
)
WHY = (
    "My father's work stopped after the rains.",
    "We are three children in school.",
    "I want to go on to a degree in science.",
    "My mother earns alone for the family.",
)


class Aid:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.random = kit, kit.random("aid")
        begun = at(kit.years[0].starts_on, 11)
        for code, name, kind in SPONSORS:
            kit.add(
                "aid_sponsors",
                id=f"aid-spn-{kit.school.short}-{code}",
                name=name,
                kind=kind,
                contact_email=f"{code}@sponsor.example",
                active=True,
                created_at=begun,
                updated_at=begun,
            )
        for year in kit.years:
            for one in PROGRAMMES:
                self.programme(year, *one)
        self.reports()

    def programme(
        self, year: AcademicYear, code: str, name: str, sponsor: str, kind: str, rupees: int, income: bool
    ) -> None:
        kit, rng, now = self.kit, self.random, year is self.kit.years[-1]
        opens, closes = year.starts_on, year.ends_on if now else year.starts_on + timedelta(120)
        id_ = f"aid-prg-{kit.school.short}-{code.lower()}-{year.starts_on.year}"
        pool = [one for one, place in kit.here[year.index] if place.level.age >= 5]
        chosen = rng.sample(pool, min(len(pool), 22))
        kit.add(
            "aid_programmes",
            id=id_,
            institution_id=kit.school.institution_id,
            code=f"{code}-{year.starts_on.year}",
            name=f"{name} {year.label}",
            sponsor_id=f"aid-spn-{kit.school.short}-{sponsor}",
            kind=kind,
            currency="INR",
            max_award_amount=rupees * RUPEE,
            budget_amount=rupees * 25 * RUPEE,
            opens_on=opens,
            closes_on=closes,
            means_tested=income,
            active=now,
            created_at=at(opens, 9),
            updated_at=at(opens, 9),
        )
        for nth, learner in enumerate(chosen):
            day, status = (
                kit.duty.workday(opens + timedelta(rng.randint(8, 60))),
                "rejected" if nth % 7 == 3 else "approved",
            )
            if now and nth >= 18:
                day, status = kit.back(rng.randint(3, 9)), ("submitted", "under_review")[nth % 2]
            elif day < kit.start or day >= kit.today - timedelta(25):
                continue
            self.apply(year, id_, learner, day, status, rupees, income)

    def apply(
        self, year: AcademicYear, programme: str, learner: Learner, day: date, status: str, rupees: int, income: bool
    ) -> None:
        kit, rng, head = self.kit, self.random, self.kit.duty.head.id
        number = len(kit.rows["aid_applications"]) + 1
        key, sent = f"{kit.school.short}-{number:05d}", at(day, 11, rng.randint(0, 59))
        decided = at(kit.duty.workday(day + timedelta(12)), 15) if status in ("approved", "rejected") else None
        kit.add(
            "aid_applications",
            id=f"aid-app-{key}",
            programme_id=programme,
            learner_id=learner.id,
            academic_year_id=year_id(kit.school, year),
            client_id=stamp(f"aid:{key}"),
            status=status,
            statement=rng.choice(WHY),
            document_file_ids=[],
            submitted_at=sent,
            decided_by_staff_profile_id=head if decided else None,
            decided_at=decided,
            decision_note=None
            if not decided
            else "Fits the rules of the sponsor."
            if status == "approved"
            else "The places of this year are given.",
            created_at=sent,
            updated_at=decided or sent,
        )
        if income:
            size, seen = rng.randint(3, 6), sent + timedelta(days=1)
            earned = rng.randint(7, 24) * 10_000
            kit.add(
                "aid_means_tests",
                id=f"aid-mt-{key}",
                application_id=f"aid-app-{key}",
                currency="INR",
                household_size=size,
                annual_household_income=earned * RUPEE,
                dependants=size - 2,
                income_band="low" if earned < 150_000 else "lower_middle",
                evidence_file_ids=[],
                assessed_by_staff_profile_id=kit.duty.first("ACCT", day).id,
                assessed_at=seen,
                created_at=seen,
                updated_at=seen,
            )
        if status != "approved" or not decided:
            return
        said = decided + timedelta(days=2)
        kit.add(
            "aid_awards",
            id=f"aid-awd-{key}",
            programme_id=programme,
            application_id=f"aid-app-{key}",
            learner_id=learner.id,
            academic_year_id=year_id(kit.school, year),
            currency="INR",
            amount=rupees * RUPEE,
            status="active",
            offered_by_staff_profile_id=head,
            offered_at=decided,
            responded_at=said,
            created_at=decided,
            updated_at=said,
        )
        for part in range(2):
            due = kit.duty.workday(said.date() + timedelta(7 + 90 * part))
            paid = due < kit.today
            kit.add(
                "aid_disbursements",
                id=f"aid-dsb-{key}-{part + 1}",
                award_id=f"aid-awd-{key}",
                currency="INR",
                amount=rupees * RUPEE // 2,
                method="bank_transfer",
                status="posted" if paid else "scheduled",
                scheduled_on=due,
                posted_at=at(due, 13) if paid else None,
                created_at=said,
                updated_at=at(due, 13) if paid else said,
            )

    def reports(self) -> None:
        """What each sponsor has paid this year, not sent yet."""
        kit, year, made = self.kit, self.kit.years[-1], at(self.kit.back(1), 16)
        sponsor_of = {row["id"]: row["sponsor_id"] for row in kit.rows["aid_programmes"]}
        award = {row["id"]: row for row in kit.rows["aid_awards"]}
        for code, _, _ in SPONSORS:
            sponsor = f"aid-spn-{kit.school.short}-{code}"
            paid = [
                row
                for row in kit.rows["aid_disbursements"]
                if row["status"] == "posted"
                and row["scheduled_on"] >= year.starts_on
                and sponsor_of[award[row["award_id"]]["programme_id"]] == sponsor
            ]
            kit.add(
                "aid_sponsor_reports",
                id=f"aid-rep-{kit.school.short}-{code}",
                sponsor_id=sponsor,
                period_start=year.starts_on,
                period_end=made.date(),
                currency="INR",
                award_count=len({row["award_id"] for row in paid}),
                disbursed_amount=sum(row["amount"] for row in paid),
                status="draft",
                created_at=made,
                updated_at=made,
            )

    def tables(self) -> Tables:
        return self.kit.tables("aid_sponsors", "aid_programmes", "aid_applications", "aid_means_tests", "aid_awards",
                               "aid_disbursements", "aid_sponsor_reports")  # fmt: skip
