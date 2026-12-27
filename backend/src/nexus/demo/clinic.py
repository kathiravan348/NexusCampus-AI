"""The sick room (M61, NEX-911). Everything here is invented; it is kept short, as notes of a school nurse are."""

from datetime import datetime, timedelta

from nexus.demo.attendance import at
from nexus.demo.kit import Kit, stamp, unique
from nexus.demo.people import Learner
from nexus.demo.rows import learner_profile
from nexus.demo.structure import Tables

WITH_ALLERGY, VACCINE_UNTIL = 0.03, 8


class Clinic:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.random = kit, kit.random("clinic")
        #: Learner → tags of what they must not eat; the canteen looks at this.
        self.allergic: dict[str, tuple[str, ...]] = {}
        self.active = [one for one, _ in kit.here[kit.years[-1].index] if one.status == "enrolled"]
        self.allergies()
        self.vaccines()
        self.medicines()
        self.visits()

    def allergies(self) -> None:
        kit, rng = self.kit, self.random
        chosen = rng.sample(self.active, round(len(self.active) * WITH_ALLERGY))
        for one in unique(kit.focus[:1], chosen):
            what = rng.choice(kit.plan.allergies)
            self.allergic[one.id] = what.tags
            made = at(max(one.joined_on, kit.start) + timedelta(rng.randint(2, 20)), 10, 0)
            made = min(made, at(kit.today - timedelta(2), 10, 0))
            kit.add(
                "allergies",
                id=kit.next_id("alg", "allergies"),
                learner_id=one.id,
                allergen=what.allergen,
                allergen_tags=list(what.tags),
                severity=what.severity,
                reaction=what.reaction,
                verified_by_staff_profile_id=kit.duty.first(kit.plan.nurse, made.date()).id
                if rng.random() < 0.8
                else None,
                created_at=made,
                updated_at=made,
            )

    def vaccines(self) -> None:
        """What the families of the small ones showed when they joined."""
        kit, rng = self.kit, self.random
        for one in self.active:
            if one.places[-1].level.age > VACCINE_UNTIL or rng.random() < 0.05:
                continue
            for number, name in enumerate(kit.plan.vaccines):
                given = one.born + timedelta(280 + number * 170 + rng.randint(0, 60))
                shown = max(at(one.joined_on, 11, 0), at(kit.start, 11, 0))
                if given >= shown.date():
                    continue
                kit.add(
                    "immunisations",
                    id=kit.next_id("imm", "immunisations"),
                    learner_id=one.id,
                    vaccine=name,
                    dose_number=1 + number % 2,
                    given_on=given,
                    source="guardian_record",
                    recorded_by_staff_profile_id=kit.duty.first(kit.plan.nurse, shown.date()).id,
                    created_at=shown,
                )

    def medicines(self) -> None:
        kit, rng = self.kit, self.random
        for number, one in enumerate(rng.sample(self.active, min(len(self.active), kit.school.sized(14)))):
            what = kit.plan.medicines[number % len(kit.plan.medicines)]
            # A course of a few days that is over, or something the learner takes all year.
            first = kit.today - timedelta(rng.randint(20, 80))
            short = number % 3 == 0
            made, order = at(first, 9, 30), kit.next_id("med", "medication_orders")
            nurse = kit.duty.first(kit.plan.nurse, first).id
            kit.add(
                "medication_orders",
                id=order,
                learner_id=one.id,
                name=what.name,
                dose=what.dose,
                route=what.route,
                schedule=what.schedule,
                instructions=what.instructions,
                starts_on=first,
                ends_on=first + timedelta(6) if short else kit.years[-1].ends_on,
                stored_at="Sick room, locked cupboard",
                created_by_staff_profile_id=nurse,
                created_at=made,
                updated_at=made,
            )
            last = first + timedelta(6) if short else kit.today
            for _, day in kit.days:
                if not first <= day <= last or (what.schedule == "as_needed" and rng.random() < 0.9):
                    continue
                id_ = kit.next_id("mda", "medication_administrations")
                done = rng.choices(("given", "refused", "missed"), (95, 2, 3))[0]
                kit.add(
                    "medication_administrations",
                    id=id_,
                    order_id=order,
                    given_at=at(day, 12, rng.randint(15, 50)),
                    outcome=done,
                    note="Away from school at that time." if done == "missed" else None,
                    given_by_staff_profile_id=nurse,
                    client_id=stamp(id_),
                )

    def visits(self) -> None:
        kit, rng = self.kit, self.random
        weights = [one.share for one in kit.plan.complaints]
        for year, day in kit.days:
            for _ in range(kit.school.times(rng.choice((0, 1, 2, 2, 3, 3, 4, 5)), rng)):
                one = rng.choice(kit.focus) if rng.random() < 0.02 else rng.choice(kit.here[year.index])[0]
                if not kit.place(one, year) or one.joined_on > day:
                    continue
                what = rng.choices(kit.plan.complaints, weights)[0]
                self.visit(
                    one, at(day, rng.randint(9, 14), rng.randint(0, 59)), what.text, what.assessment, what.outcome
                )
            for _ in range(kit.school.times(0.09, rng)):
                self.accident(
                    rng.choice(kit.here[year.index])[0], at(day, rng.choice((10, 12, 15)), rng.randint(0, 40))
                )

    def visit(self, one: Learner, came: datetime, text: str, assessment: str, outcome: str) -> str:
        kit, rng = self.kit, self.random
        left = came + timedelta(minutes=rng.randint(8, 70))
        id_ = kit.next_id("clv", "clinic_visits")
        called = outcome in ("sent_home", "hospital", "referred")
        kit.add(
            "clinic_visits",
            id=id_,
            campus_id=kit.school.campus_id,
            patient_kind="learner",
            patient_ref_id=learner_profile(one),
            arrived_at=came,
            left_at=left,
            complaint=text,
            assessment=assessment,
            outcome=outcome,
            guardian_notified_at=came + timedelta(minutes=6) if called else None,
            seen_by_staff_profile_id=kit.duty.first(kit.plan.nurse, came.date()).id,
            client_id=stamp(id_),
            created_at=came,
            updated_at=left,
        )
        return id_

    def accident(self, one: Learner, when: datetime) -> None:
        kit, rng = self.kit, self.random
        place, text, injury = rng.choice(kit.plan.accidents)
        if one.joined_on > when.date():
            return
        visit = self.visit(one, when + timedelta(minutes=6), text, "Cleaned and covered.", "returned_to_class")
        kit.add(
            "health_incidents",
            id=kit.next_id("hin", "health_incidents"),
            campus_id=kit.school.campus_id,
            learner_id=one.id,
            occurred_at=when,
            place=place,
            description=text,
            injury=injury,
            clinic_visit_id=visit,
            guardian_notified_at=when + timedelta(minutes=30) if injury != "none" else None,
            reported_by_staff_profile_id=kit.duty.one((kit.plan.sports, kit.plan.nurse), when.date(), rng).id,
            created_at=when + timedelta(minutes=40),
        )

    def tables(self) -> Tables:
        return self.kit.tables(
            "clinic_visits",
            "allergies",
            "immunisations",
            "health_incidents",
            "medication_orders",
            "medication_administrations",
        )
