"""The days of the smallest (M37, NEX-912): diary, observations, milestones, handing over and children per adult."""

from collections import defaultdict
from datetime import date, timedelta

from nexus.demo.attendance import at
from nexus.demo.kit import Kit, clock, stamp
from nexus.demo.people import Learner, Place
from nexus.demo.structure import Tables, group_id

SMALL = 4  # UKG: the age reached there
MILESTONES = (
    ("SOCIAL", "Plays with others and waits for a turn."),
    ("LANGUAGE", "Tells a short story in own words."),
    ("NUMBERS", "Counts ten things one by one."),
    ("HANDS", "Holds a crayon well and draws a closed shape."),
    ("SELF", "Washes hands and packs the bag alone."),
)
ACTIVITIES = ("Built a tower with blocks.", "Painted with fingers.", "Sang the rhyme of the week.",
              "Planted green gram in a cup.", "Played with sand and water.")  # fmt: skip
SEEN = ("Shared the blocks with a friend and waited for a turn.", "Told the class about a visit to the market.",
        "Counted the steps to the hall up to ten.", "Drew the family and named each person.",
        "Packed the bag without help.")  # fmt: skip
DIARY_DAYS, DOOR_DAYS, PER_ADULT = 10, 5, 20


class EarlyYears:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.random = kit, kit.random("early-years")
        self.outcomes: list[str] = []
        year = kit.years[-1]
        groups: dict[tuple[str, str], list[tuple[Learner, Place]]] = defaultdict(list)
        for learner, place in kit.here[year.index]:
            if place.level.age <= (99 if kit.school.type == "ey" else SMALL) and learner.status == "enrolled":
                groups[place.level.code, place.section].append((learner, place))
        if not groups:
            return
        self.goals()
        days = [day for _, day in kit.days[-DIARY_DAYS:]]
        for (level, section), members in groups.items():
            teacher = kit.teacher_of(year, members[0][1])
            for nth, day in enumerate(days):
                self.ratio(group_id(kit.school, year, level, section), day, len(members))
                for learner, _ in members:
                    self.diary(learner, teacher, day)
                    if nth >= DIARY_DAYS - DOOR_DAYS:
                        self.door(learner, teacher, day)
            for learner, _ in members:
                self.watch(learner, teacher)

    def goals(self) -> None:
        kit, made = self.kit, at(self.kit.years[0].starts_on, 9)
        frame = kit.add(
            "outcome_frameworks",
            id=f"ofw-{kit.school.short}-early",
            institution_id=kit.school.institution_id,
            code=f"{kit.school.short.upper()}-EARLY",
            name="First steps",
            kind="milestones",
            source="local",
            version="1",
            active=True,
            created_at=made,
            updated_at=made,
        )
        for order, (code, text) in enumerate(MILESTONES, 1):
            self.outcomes.append(
                kit.add(
                    "outcomes",
                    id=f"out-{kit.school.short}-early-{order}",
                    framework_id=frame,
                    code=f"EARLY-{code}",
                    statement=text,
                    order=order,
                    subject_ids=[],
                    year_level_ids=[],
                    created_at=made,
                    updated_at=made,
                )
            )

    def ratio(self, group: str, day: date, size: int) -> None:
        here = size - self.random.randint(0, 4)
        self.kit.add("ratio_snapshots", id=f"rat-{group.removeprefix('clg-')}-{day:%Y%m%d}", class_group_id=group,
                     at=at(day, 10), children_present=here, staff_present=2, max_children_per_staff=PER_ADULT,
                     within_ratio=here <= 2 * PER_ADULT)  # fmt: skip

    def diary(self, learner: Learner, teacher: str, day: date) -> None:
        kit, rng = self.kit, self.random
        lines = [
            ("activity", "10:20", None, rng.choice(ACTIVITIES)),
            ("meal", "12:15", rng.choice(("some", "most", "all")), None),
        ]
        if rng.random() < 0.05:
            lines.append(("note", "14:00", None, "A little tired today; rested for a while."))
        for kind, hour, amount, note in lines:
            id_ = f"dia-{learner.id.removeprefix('lrn-')}-{day:%Y%m%d}-{kind}"
            when = clock(day, hour, rng.randint(0, 20))
            kit.add(
                "diary_entries",
                id=id_,
                learner_id=learner.id,
                kind=kind,
                occurred_at=when,
                amount=amount,
                note=note,
                shared_with_family=True,
                date=day,
                created_at=when,
                client_id=stamp(id_),
                recorded_by_staff_profile_id=teacher,
            )

    def door(self, learner: Learner, teacher: str, day: date) -> None:
        rng, guardian = self.random, self.random.choice(learner.home.guardians)
        for kind, hour in (("drop_off", "08:35"), ("pick_up", "15:35")):
            id_ = f"pck-{learner.id.removeprefix('lrn-')}-{day:%Y%m%d}-{kind[:1]}"
            self.kit.add(
                "pickup_checks",
                id=id_,
                learner_id=learner.id,
                date=day,
                kind=kind,
                at=clock(day, hour, rng.randint(0, 20)),
                collector_kind="guardian",
                collector_ref_id=guardian.id,
                verification="known_to_staff",
                outcome="released",
                client_id=stamp(id_),
                recorded_by_staff_profile_id=teacher,
            )

    def watch(self, learner: Learner, teacher: str) -> None:
        kit, rng, key = self.kit, self.random, learner.id.removeprefix("lrn-")
        for nth, outcome in enumerate(self.outcomes):
            status = rng.choices(("achieved", "emerging", "not_yet"), (5, 3, 1))[0]
            seen = kit.duty.workday(kit.today - timedelta(rng.randint(5, 90)))
            seen = min(seen, kit.back(1))
            proof = []
            if status == "achieved" and rng.random() < 0.4:
                proof = [
                    kit.add(
                        "observations",
                        id=f"obs-{key}-{nth}",
                        learner_ids=[learner.id],
                        observed_at=at(seen, 11),
                        text=SEEN[nth],
                        milestone_outcome_ids=[outcome],
                        ai_suggested_outcome_ids=[],
                        media_item_ids=[],
                        shared_with_family=True,
                        created_at=at(seen, 11, 5),
                        updated_at=at(seen, 11, 5),
                        client_id=stamp(f"obs-{key}-{nth}"),
                        recorded_by_staff_profile_id=teacher,
                    )
                ]
            kit.add(
                "milestone_progress",
                id=f"mil-{key}-{nth}",
                learner_id=learner.id,
                outcome_id=outcome,
                status=status,
                achieved_on=seen if status == "achieved" else None,
                evidence_observation_ids=proof,
                assessed_by_staff_profile_id=teacher,
                updated_at=at(seen, 15),
            )

    def tables(self) -> Tables:
        # Its framework and outcomes are written with those of the syllabus.
        return self.kit.tables(
            "ratio_snapshots", "diary_entries", "pickup_checks", "observations", "milestone_progress"
        )
