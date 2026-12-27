"""The two year-ends (M86) and the papers of those who left or asked for one (M22), NEX-912."""

import json
import random
from collections import Counter, defaultdict
from datetime import date, timedelta

from nexus.demo.attendance import at
from nexus.demo.calendar import AcademicYear
from nexus.demo.fees import Fees
from nexus.demo.kit import Kit, stamp, unique
from nexus.demo.people import Learner, Place
from nexus.demo.structure import Tables, group_id, year_id

LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
CONDUCT = ("Good", "Very good", "Good", "Satisfactory")
LEFT = {"graduated": "Finished the last class", "transferred_out": "The family moved"}
#: What families ask for: kind, share and the reason they give.
ASKED = (
    ("bonafide", 6, "Opening a bank account for the learner"),
    ("bonafide", 5, "Scholarship application"),
    ("study", 4, "Community certificate"),
    ("fee", 6, "Income tax return of the parent"),
    ("character", 2, None),
)
A_YEAR = 70


class YearEnd:
    def __init__(self, kit: Kit, fees: Fees) -> None:
        self.kit, self.random = kit, kit.random("year-end")
        self.paid: dict[tuple[str, str], int] = defaultdict(int)
        year_of = {plan.id: year_id(kit.school, kit.years[index]) for (index, _), plan in fees.plans.plans.items()}
        for invoice in fees.invoices:
            if invoice["status"] != "void":
                self.paid[invoice["learner_id"], year_of[invoice["fee_plan_id"]]] += invoice["paid"]
        self.issued: list[tuple[date, Learner, Place, str, str | None]] = []
        for before, after in zip(kit.years, kit.years[1:], strict=False):
            self.move_up(before, after)
        self.ask()
        self.print()

    def move_up(self, before: AcademicYear, after: AcademicYear) -> None:
        """One run for the whole school: tried out first, then confirmed in the summer break."""
        kit, counts = self.kit, Counter[str]()
        run, done = kit.next_id("rol", "rollover_runs"), at(after.starts_on - timedelta(12), 11, 20)
        for learner, place in kit.here[before.index]:
            following = kit.place(learner, after)
            action = "promote" if following else "graduate" if learner.status == "graduated" else "transfer"
            counts[action] += 1
            enrolment = f"enr-{learner.id.removeprefix('lrn-')}"
            kit.add(
                "promotion_decisions",
                id=f"{run}-{len(kit.rows['promotion_decisions']) + 1:06d}",
                list_order=len(kit.rows["promotion_decisions"]) + 1,
                run_id=run,
                learner_id=learner.id,
                action=action,
                to_class_group_id=following and group_id(kit.school, after, following.level.code, following.section),
                overridden_by_staff_profile_id=None if action != "transfer" else kit.duty.head.id,
                previous_enrolment_id=f"{enrolment}-{before.starts_on.year}",
                new_enrolment_id=f"{enrolment}-{after.starts_on.year}" if following else None,
                previous_learner_status="enrolled",
            )
            if not following:
                day = kit.duty.workday(before.ends_on + timedelta(self.random.randint(1, 9)))
                self.issued.append((day, learner, place, "transfer", None))
        kit.add(
            "rollover_runs",
            id=run,
            list_order=before.index + 1,
            institution_id=kit.school.institution_id,
            from_academic_year_id=year_id(kit.school, before),
            to_academic_year_id=year_id(kit.school, after),
            status="completed",
            promote_count=counts["promote"],
            detain_count=0,
            graduate_count=counts["graduate"],
            transfer_count=counts["transfer"],
            skip_count=0,
            carry_forward_fees=True,
            rollback_until=done + timedelta(14),
            created_by_staff_profile_id=kit.duty.head.id,
            created_at=done - timedelta(4),
            updated_at=done,
        )

    def ask(self) -> None:
        kit, rng = self.kit, self.random
        for year in kit.years:
            days = [day for one, day in kit.days if one is year]
            here = kit.here[year.index]
            wanted = [rng.choice(here) for _ in range(kit.school.sized(A_YEAR * len(days) / 220))]
            if year is kit.years[-1]:
                wanted += [(one, one.places[-1]) for one in unique(kit.focus) if one.places[-1].year == year.index]
            for learner, place in wanted:
                kind, _, purpose = rng.choices(ASKED, [share for _, share, _ in ASKED])[0]
                if kind == "fee" and not self.paid[learner.id, year_id(kit.school, year)]:
                    kind, purpose = "bonafide", ASKED[0][2]
                self.issued.append((rng.choice(days), learner, place, kind, purpose))

    def print(self) -> None:
        kit, school, numbers = self.kit, self.kit.school, Counter[int]()
        address = ["1, Example Campus Road", f"{school.city} {school.postal_code}", "Tamil Nadu"]
        for day, learner, place, kind, purpose in sorted(self.issued, key=lambda one: (one[0], one[1].id)):
            if day < kit.start or not kit.duty.past(day):
                continue
            numbers[day.year] += 1
            year = kit.years[place.year]
            paid = self.paid[learner.id, year_id(school, year)]
            number = f"CERT-{day.year}-{numbers[day.year]:05d}"
            left = kind == "transfer"
            words = {
                "institutionName": school.name,
                "campusName": f"{school.city} campus",
                "address": address,
                "learnerName": learner.shown,
                "learnerNumber": learner.number,
                "className": place.level.title(place.section),
                "academicYear": year.label,
                "admittedOn": learner.joined_on,
                "leftOn": learner.left_on if left else None,
                "dateOfBirth": learner.born if left else None,
                "purpose": purpose,
                "conduct": self.random.choice(CONDUCT) if left or kind == "character" else None,
                "reason": LEFT[learner.status] if left else None,
                "paid": [{"currency": "INR", "amount": paid}] if kind == "fee" else [],
            }
            letters = random.Random(stamp(f"{school.key}:{number}"))  # noqa: S311
            kit.add(
                "issued_documents",
                id=kit.next_id("doc", "issued_documents"),
                list_order=len(kit.rows["issued_documents"]) + 1,
                learner_id=learner.id,
                kind=kind,
                number=number,
                template_id="nexus-certificate",
                issued_on=day,
                signatures=[],
                verification_code="".join(letters.choices(LETTERS, k=12)),
                revoked=False,
                content=json.dumps(words, default=str, ensure_ascii=False),
            )

    def tables(self) -> Tables:
        return self.kit.tables("rollover_runs", "promotion_decisions", "issued_documents")
