"""Credits, chosen subjects and theses of a college (M42), NEX-902."""

from datetime import timedelta
from typing import Any

from nexus.demo.attendance import at
from nexus.demo.calendar import AcademicYear
from nexus.demo.institutions import Level
from nexus.demo.kit import Kit, stamp
from nexus.demo.people import Learner, Place
from nexus.demo.structure import Tables, group_id, program_id, subject_id, year_id

#: Kind of subject → credits of the whole year.
CREDITS = {"core": 6, "elective": 6, "lab": 3, "project": 10}
#: Category of the rule, its name, and the kinds of subject that count for it.
RULES = (
    ("core", "Core theory", "core"),
    ("skill", "Laboratories and practicals", "lab"),
    ("elective", "Electives", "elective"),
    ("project", "Project and thesis", "project"),
)
#: Still not passed long after the year.
ARREAR, PASS = 0.035, 50
STAGES = (("Topic agreed", 20), ("Review of literature", 60), ("First results", 120), ("Draft handed in", 190),
          ("Viva", 225))  # fmt: skip


class Credits:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.random = kit, kit.random("credits")
        self.tracks: dict[str, list[Level]] = {}
        for level in kit.school.levels:
            self.tracks.setdefault(level.track, []).append(level)
        self.rules()
        self.audits()
        for year in kit.years[1:]:
            self.windows(year)
        self.theses()
        self.advice()

    def subjects(self, level: Level, kind: str) -> list[str]:
        found = [one.subject for lessons in level.lessons.values() for one in lessons]
        return [code for code in dict.fromkeys(found) if self.kit.school.subjects[code].kind == kind]

    def rule_id(self, track: str, nth: int) -> str:
        return f"prq-{self.kit.school.short}-{track}-{nth}".lower()

    def rules(self) -> None:
        kit = self.kit
        #: Course → number of the rule → credits needed.
        self.needed: dict[str, dict[int, int]] = {}
        for track, levels in self.tracks.items():
            self.needed[track] = {}
            for nth, (category, name, kind) in enumerate(RULES):
                codes = [code for level in levels for code in self.subjects(level, kind)]
                if not codes:
                    continue
                self.needed[track][nth] = needs = len(codes) * CREDITS[kind]
                kit.add("program_requirements", id=self.rule_id(track, nth), name=name, category=category,
                        program_id=program_id(kit.school, levels[0].program), credit_system="cbcs", min_credits=needs,
                        max_credits=needs + 12, effective_from_year_id=year_id(kit.school, kit.years[0]))  # fmt: skip
                for position, code in enumerate(dict.fromkeys(codes), 1):
                    kit.add("program_requirement_subjects", requirement_id=self.rule_id(track, nth), position=position,
                            subject_id=subject_id(kit.school, code))  # fmt: skip

    def audits(self) -> None:
        """How far each student is, worked out after the last results; those who left with a degree have all."""
        kit = self.kit
        for learner in kit.community.learners:
            place = learner.places[-1]
            if learner.status not in ("enrolled", "graduated"):
                continue
            done = learner.status == "graduated"
            track = place.level.track
            behind = [one for one in self.tracks[track] if one.order < place.level.order or done]
            if not behind:
                continue
            lines, all_ = [], True
            for nth, needs in self.needed[track].items():
                kind = RULES[nth][2]
                codes = [code for level in behind for code in self.subjects(level, kind)]
                open_ = 0 if done else sum(self.random.random() < ARREAR for _ in codes)
                earned = (len(codes) - open_) * CREDITS[kind]
                lines.append((nth, earned, needs))
                all_ = all_ and earned >= needs
            id_ = kit.next_id("dga", "degree_audits")
            day = learner.left_on or kit.years[-1].starts_on + timedelta(20)
            kit.add(
                "degree_audits", id=id_, learner_id=learner.id, program_id=program_id(kit.school, place.level.program),
                    computed_at=at(min(day, kit.back(1)), 18), credits_earned=sum(x[1] for x in lines),
                    credits_required=sum(x[2] for x in lines), gpa=min(10, round(kit.average(learner) / 10 + 0.4, 2)),
                    gpa_scale=10, eligible_to_graduate=all_)  # fmt: skip
            for position, (nth, earned, needs) in enumerate(lines, 1):
                kit.add("degree_audit_requirements", audit_id=id_, position=position,
                        requirement_id=self.rule_id(track, nth), credits_earned=earned, credits_required=needs,
                        satisfied=earned >= needs)  # fmt: skip

    def windows(self, year: AcademicYear) -> None:
        """At the start of a year everybody names the elective they want first, and others in case it is full."""
        kit, rng = self.kit, self.random
        offered = {level.code: self.subjects(level, "elective") for level in kit.school.levels}
        for level in kit.school.levels:
            if not offered[level.code]:
                continue
            id_ = f"rgw-{kit.school.short}-{year.starts_on.year}-{level.code}".lower()
            opens = at(year.starts_on - timedelta(12), 9)
            kit.add("registration_windows", id=id_, program_id=program_id(kit.school, level.program),
                    year_level_id=f"ylv-{kit.school.short}-{level.code}".lower(),
                    academic_year_id=year_id(kit.school, year), period_id=None, opens_at=opens,
                    closes_at=opens + timedelta(days=16, hours=8), min_credits=6, max_credits=12,
                    status="closed")  # fmt: skip
            others = [
                (other, code)
                for other in kit.school.levels
                if other.order == level.order and other.track != level.track
                for code in offered[other.code]
            ]
            dean = kit.duty.first("VHEAD", year.starts_on).id
            for learner, place in kit.here[year.index]:
                if place.level is level:
                    second = rng.sample(others, min(2, len(others)))
                    self.choose(learner, place, year, id_, offered[level.code], second, dean)

    def choose(
        self, learner: Learner, place: Place, year: AcademicYear, window: str, own: list[str],
        others: list[tuple[Level, str]], dean: str,
    ) -> None:  # fmt: skip
        kit = self.kit
        id_ = kit.next_id("elr", "elective_registrations")
        sent = at(year.starts_on - timedelta(self.random.randint(1, 11)), 18, self.random.randint(0, 59))
        kit.add("elective_registrations", id=id_, window_id=window, learner_id=learner.id, status="confirmed",
                decided_by_staff_profile_id=dean, decided_at=at(year.starts_on + timedelta(6), 15),
                client_id=stamp(id_), submitted_at=sent, decision_keys=[])  # fmt: skip
        names = [f"{self._class(place.level, place.section, year)}-{code}".lower() for code in own]
        names += [f"{self._class(level, level.sections[0], year)}-{code}".lower() for level, code in others]
        for priority, offering in enumerate(names, 1):
            kit.add("elective_registration_choices", registration_id=id_, priority=priority,
                    subject_offering_id=offering)  # fmt: skip

    def _class(self, level: Level, section: str, year: AcademicYear) -> str:
        return "off" + group_id(self.kit.school, year, level.code, section).removeprefix("clg")

    def theses(self) -> None:
        kit, rng, texts = self.kit, self.random, self.kit.school.college.theses if self.kit.school.college else {}
        teachers = {key: [s.id for s in kit.community.staff if s.expert == key] for key in texts}
        seen: dict[str, int] = dict.fromkeys(texts, 0)
        for year in kit.years:
            for learner, place in kit.here[year.index]:
                expert = next((x.expert for x in place.level.lessons_of(place.section)
                               if kit.school.subjects[x.subject].name == "Thesis"), "")  # fmt: skip
                if expert not in texts:
                    continue
                titles, number = texts[expert], seen[expert]
                seen[expert] += 1
                begun = at(year.starts_on + timedelta(15), 11)
                steps = [(name, year.starts_on + timedelta(day)) for name, day in STAGES]
                done = [due < kit.today for _, due in steps]
                stage = "accepted" if all(done) else ("proposal", "in_progress", "in_progress", "in_progress",
                                                      "submitted")[min(sum(done), 4)]  # fmt: skip
                last = max([begun, *(at(due, 16) for (_, due), over in zip(steps, done, strict=True) if over)])
                id_ = kit.next_id("ths", "theses")
                places = ("in a small town", "for the monsoon", "with low-cost sensors", "for older buildings")
                title = titles[number % len(titles)]
                if number >= len(titles):
                    title += " " + places[number // len(titles) % len(places)]
                kit.add("theses", id=id_, learner_id=learner.id, title=title, stage=stage,
                        external_examiner_name="Dr. R. Ezhilarasi" if stage == "accepted" else None,
                        originality_signal_id=None, created_at=begun, updated_at=last)  # fmt: skip
                for position, one in enumerate(rng.sample(teachers[expert], 1 + (rng.random() < 0.3)), 1):
                    kit.add("thesis_supervisors", thesis_id=id_, position=position, staff_profile_id=one)
                for position, ((name, due), over) in enumerate(zip(steps, done, strict=True), 1):
                    kit.add("thesis_milestones", thesis_id=id_, position=position, name=name, due_on=due,
                            completed_on=due - timedelta(rng.randint(0, 4)) if over else None)  # fmt: skip

    def advice(self) -> None:
        """Suggestions of the assistant which a teacher looks at before the student sees them."""
        kit, rng = self.kit, self.random
        reasons = ("Builds on the subject with your best marks.", "Asked for by firms that came last season.",
                   "Closes a gap from the first year.")  # fmt: skip
        electives = [code for code, one in kit.school.subjects.items() if one.kind == "elective"]
        near = [learner for learner, place in kit.here[kit.years[-1].index]
                if learner.status == "enrolled" and place.level not in kit.school.finals]  # fmt: skip
        if not electives or not near:
            return
        chosen = {one.id: one for one in (*rng.sample(near, min(len(near), kit.school.sized(20))), *kit.focus)}
        for learner in chosen.values():
            place = learner.places[-1]
            id_, day = kit.next_id("pad", "path_advice"), kit.back(rng.randint(3, 40))
            seen = rng.random() < 0.7
            low = kit.average(learner) < PASS + 8
            row: dict[str, Any] = {"reviewed_by_staff_profile_id": None, "reviewed_at": None}
            if seen:
                row = {"reviewed_by_staff_profile_id": kit.teacher_of(kit.years[-1], place),
                       "reviewed_at": at(day, 16)}  # fmt: skip
            kit.add("path_advice", id=id_, learner_id=learner.id, ai_generated=True, tier="balanced",
                    warnings=["The average is close to the pass mark. Take one elective at a time."] if low else [],
                    status="reviewed" if seen else "draft", created_at=at(day, 11), review_key=None, **row)  # fmt: skip
            for position, code in enumerate(rng.sample(electives, min(2, len(electives))), 1):
                kit.add("path_advice_suggestions", advice_id=id_, position=position, reason=rng.choice(reasons),
                        subject_id=subject_id(kit.school, code))  # fmt: skip

    def tables(self) -> Tables:
        return self.kit.tables(
            "program_requirements", "program_requirement_subjects", "registration_windows", "elective_registrations",
            "elective_registration_choices", "degree_audits", "degree_audit_requirements", "theses",
            "thesis_supervisors", "thesis_milestones", "path_advice", "path_advice_suggestions",
        )  # fmt: skip
