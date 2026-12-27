"""Behaviour, talks with the counsellor and protection of learners (M62, NEX-911).

The cases are mild on purpose and end well: this is a demo that people watch over a shoulder.
"""

from datetime import timedelta

from nexus.demo.attendance import at
from nexus.demo.kit import Kit, stamp
from nexus.demo.structure import Tables


class Wellbeing:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.random = kit, kit.random("wellbeing")
        self.points()
        self.incidents()
        self.talks()
        self.cases()

    def points(self) -> None:
        kit, rng = self.kit, self.random
        for year, day in kit.days:
            for _ in range(kit.school.times(rng.randint(4, 14), rng)):
                one, place = rng.choice(kit.here[year.index])
                if rng.random() < 0.03:
                    one = rng.choice(kit.focus)
                    place = kit.place(one, year) or place
                if one.joined_on > day or kit.place(one, year) is None:
                    continue
                good = rng.random() < 0.78
                category, note = rng.choice(kit.plan.praise if good else kit.plan.warnings)
                id_ = kit.next_id("bhp", "behaviour_points")
                kit.add(
                    "behaviour_points",
                    id=id_,
                    learner_id=one.id,
                    kind="positive" if good else "negative",
                    category=category,
                    points=rng.choice((1, 2, 2, 3, 5)) if good else -rng.choice((1, 1, 2, 3)),
                    awarded_at=at(day, rng.randint(9, 15), rng.randint(0, 59)),
                    awarded_by_staff_profile_id=kit.teacher_of(year, place),
                    note=note,
                    client_id=stamp(id_),
                )

    def incidents(self) -> None:
        kit, rng = self.kit, self.random
        for year, day in kit.days:
            if not kit.school.times(0.14, rng):
                continue
            place, severity, text, done = rng.choice(kit.plan.incidents)
            _, where = rng.choice(kit.here[year.index])
            mates = [
                other
                for other, there in kit.here[year.index]
                if (there.level, there.section) == (where.level, where.section)
            ]
            when, id_ = at(day, rng.choice((10, 12, 15)), rng.randint(0, 50)), kit.next_id("bhi", "behaviour_incidents")
            kit.add(
                "behaviour_incidents",
                id=id_,
                occurred_at=when,
                place=place,
                severity=severity,
                narrative=text,
                action_taken=done,
                guardian_notified_at=when + timedelta(hours=1) if severity != "low" else None,
                reported_by_staff_profile_id=kit.teacher_of(year, where),
                created_at=when + timedelta(minutes=30),
                updated_at=when + timedelta(hours=2),
            )
            for position, other in enumerate(rng.sample(mates, 2 if severity != "low" else 1)):
                kit.add(
                    "behaviour_incident_learners",
                    id=f"{id_}-{position + 1}",
                    incident_id=id_,
                    learner_id=other.id,
                    position=position,
                )

    def talks(self) -> None:
        """Some learners come a few times, two or three weeks apart."""
        kit, rng = self.kit, self.random
        for year, day in kit.days:
            if rng.random() > 0.3:
                continue
            one = rng.choice(kit.of_age(year, 10))
            for turn in range(rng.randint(1, 4)):
                then = kit.duty.workday(day + timedelta(17 * turn))
                if not kit.duty.past(then) or then > year.ends_on:
                    break
                start = at(then, rng.randint(10, 14), rng.choice((0, 30)))
                kit.add(
                    "counselling_sessions",
                    id=kit.next_id("cns", "counselling_sessions"),
                    learner_id=one.id,
                    counsellor_staff_profile_id=kit.duty.first(kit.plan.counsellor, then).id,
                    starts_at=start,
                    duration_minutes=rng.choice((20, 30, 30, 45)),
                    mode=rng.choices(("in_person", "phone"), (9, 1))[0],
                    notes=kit.plan.talks[min(turn, len(kit.plan.talks) - 1)] if turn else rng.choice(kit.plan.talks),
                    follow_up_on=then + timedelta(17) if turn < 2 else None,
                    created_at=start + timedelta(minutes=50),
                    updated_at=start + timedelta(minutes=50),
                )

    def cases(self) -> None:
        kit, rng = self.kit, self.random
        lead = kit.duty.first(kit.plan.counsellor, kit.today).id
        active = [one for one in kit.of_age(kit.years[-1], 8) if one.status == "enrolled" and one not in kit.focus]
        for number, one in enumerate(rng.sample(active, min(len(active), len(kit.plan.cases)))):
            category, level, notes = kit.plan.cases[number]
            opened = at(kit.duty.workday(max(one.joined_on, kit.today - timedelta(70 + 45 * number))), 11, 0)
            opened = min(opened, at(kit.today - timedelta(12), 11, 0))
            done = notes[-1][0] == "outcome"
            step = min(timedelta(9), (at(kit.today, 0, 0) - opened) / (len(notes) + 1))
            last, id_ = opened + step * (len(notes) - 1), kit.next_id("sgc", "safeguarding_cases")
            kit.add(
                "safeguarding_cases",
                id=id_,
                learner_id=one.id,
                category=category,
                level=level,
                status="closed" if done else "monitoring" if len(notes) > 2 else "open",
                lead_staff_profile_id=lead,
                opened_at=opened,
                closed_at=last if done else None,
                created_at=opened,
                updated_at=last,
            )
            for turn, (kind, text) in enumerate(notes):
                kit.add(
                    "safeguarding_chronology_entries",
                    id=f"{id_}-{turn + 1}",
                    case_id=id_,
                    at=opened + step * turn,
                    kind=kind,
                    text=text,
                    author_staff_profile_id=lead,
                )

    def tables(self) -> Tables:
        return self.kit.tables(
            "behaviour_points",
            "behaviour_incidents",
            "behaviour_incident_learners",
            "counselling_sessions",
            "safeguarding_cases",
            "safeguarding_chronology_entries",
        )
