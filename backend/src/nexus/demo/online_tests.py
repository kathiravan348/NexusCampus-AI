"""Question banks, short tests on the screen (M33) and how well each topic is known (M35), NEX-912."""

from collections import Counter
from datetime import timedelta
from typing import NamedTuple

from nexus.demo.attendance import at
from nexus.demo.kit import Kit, stamp
from nexus.demo.people import Learner
from nexus.demo.structure import Tables, subject_id
from nexus.demo.syllabus import Course, Syllabus

LETTERS = "ABCD"
FROM_AGE = 11  # Class 6
TAKES_PART = 0.45
#: Score from which a topic counts as such.
STAGES = ((8_500, "mastered"), (7_000, "secure"), (5_000, "developing"), (0, "emerging"))


class Question(NamedTuple):
    id: str
    right: str
    options: tuple[str, ...]


class OnlineTests:
    def __init__(self, kit: Kit, syllabus: Syllabus) -> None:
        self.kit, self.random, self.syllabus = kit, kit.random("tests"), syllabus
        self.banks: dict[str, list[Question]] = {}
        self.known: dict[str, float] = {}
        for course in syllabus.courses:
            self.known_topics(course)
            questions = self.bank(course)
            if questions and course.taught.level.age >= FROM_AGE:
                self.test(course, questions)
        self.paths()

    def skill(self, learner: Learner) -> float:
        return self.known.setdefault(learner.id, min(0.97, max(0.3, self.random.gauss(0.7, 0.14))))

    def bank(self, course: Course) -> list[Question]:
        kit, subject = self.kit, course.taught.lesson.subject
        if subject in self.banks or subject not in kit.school.questions:
            return self.banks.get(subject, [])
        code, made = f"{kit.school.short}-{subject}".lower(), at(kit.years[0].starts_on, 11, 0)
        stamps = {"created_at": made, "updated_at": made}
        bank = kit.add("question_banks", id=f"qbk-{code}", institution_id=kit.school.institution_id, code=subject,
                       name=f"{kit.school.subjects[subject].name}: short questions",
                       subject_ids=[subject_id(kit.school, subject)], editor_staff_profile_ids=[course.taught.teacher],
                       **stamps)  # fmt: skip
        self.banks[subject] = []
        for nth, text in enumerate(kit.school.questions[subject], 1):
            stem, *answers = text.split("|")
            right = answers[0]
            self.random.shuffle(answers)
            options = [{"id": letter, "text": answer, "correct": answer == right}
                       for letter, answer in zip(LETTERS, answers, strict=True)]  # fmt: skip
            id_ = kit.add(
                "question_items", id=f"qit-{code}-{nth}", bank_id=bank, kind="single_choice", stem=stem,
                language="en-IN" if stem.isascii() else "ta-IN", options=options, accepted_answers=[], max_points=1,
                negative_points=0, difficulty=("easy", "medium", "medium", "hard")[nth % 4], outcome_ids=[],
                qti_identifier=f"qti-{code}-{nth}", source="manual", status="approved", version=1,
                created_by_profile_id=course.taught.teacher, **stamps,
            )  # fmt: skip
            self.banks[subject].append(Question(id_, LETTERS[answers.index(right)], tuple(LETTERS)))
        return self.banks[subject]

    def test(self, course: Course, questions: list[Question]) -> None:
        kit, rng = self.kit, self.random
        opens = at(kit.duty.workday(kit.today - timedelta(rng.randint(8, 25))), 8, 0)
        closes = opens + timedelta(days=rng.choice((7, 14, 40)))
        open_ = closes.date() > kit.today
        id_ = f"tst-{course.key}"
        kit.add(
            "online_tests",
            id=id_,
            course_space_id=course.space,
            title=f"Short test: {kit.school.subjects[course.taught.lesson.subject].name}",
            mode="practice",
            sections=[
                {
                    "id": f"tsc-{course.key}",
                    "title": "All questions",
                    "itemIds": [q.id for q in questions],
                    "pool": None,
                }
            ],
            time_limit_minutes=15,
            opens_at=opens,
            closes_at=closes,
            attempts_allowed=None,
            shuffle_options=True,
            show_results="immediately",
            pass_mark_bps=5_000,
            proctored=False,
            status="open" if open_ else "closed",
            created_at=opens - timedelta(days=2),
            updated_at=opens,
        )
        last = min(closes.date(), kit.today) - timedelta(1)
        picked = [Counter[str]() for _ in questions]
        for learner in course.learners:
            if learner not in kit.focus and rng.random() > TAKES_PART:
                continue
            attempt = f"tat-{course.key}-{learner.id.removeprefix('lrn-')}"
            started = at(opens.date() + timedelta(rng.randint(0, (last - opens.date()).days)), rng.randint(17, 20), 5)
            chosen = [q.right if rng.random() < self.skill(learner) else rng.choice(q.options) for q in questions]
            score = sum(letter == q.right for letter, q in zip(chosen, questions, strict=True))
            kit.add(
                "test_attempts",
                id=attempt,
                test_id=id_,
                learner_id=learner.id,
                attempt_number=1,
                status="released",
                started_at=started,
                submitted_at=started + timedelta(minutes=rng.randint(3, 12)),
                score_points=score,
                max_points=len(questions),
                client_id=stamp(attempt),
            )
            for nth, (letter, question) in enumerate(zip(chosen, questions, strict=True)):
                picked[nth][letter] += 1
                kit.add(
                    "test_responses",
                    id=f"trp-{attempt[4:]}-{nth}",
                    attempt_id=attempt,
                    item_id=question.id,
                    selected_option_ids=[letter],
                    flagged=False,
                    auto_score=int(letter == question.right),
                    answered_at=started + timedelta(minutes=nth / 2 + 1),
                )
        for question, counts in zip(questions, picked, strict=True):
            if counts:
                kit.add("item_statistics", id=f"ist-{course.key}-{question.id[-1]}", item_id=question.id, test_id=id_,
                        responses=counts.total(), facility_bps=counts[question.right] * 10_000 // counts.total(),
                        discrimination=round(rng.uniform(0.2, 0.6), 2), option_counts=dict(sorted(counts.items())),
                        computed_at=at(last + timedelta(1), 1, 0))  # fmt: skip

    def known_topics(self, course: Course) -> None:
        """What was taught in the first part of the year, for each learner."""
        outcomes = self.syllabus.outcomes[course.taught.level.program, course.taught.lesson.subject]
        for learner in course.learners:
            for outcome in outcomes[:: len(outcomes) // 2 or 1][:2]:
                score = int(max(0.15, min(1.0, self.skill(learner) + self.random.uniform(-0.15, 0.15))) * 10_000)
                seen = at(self.kit.today - timedelta(self.random.randint(5, 60)), 16, 0)
                self.kit.add(
                    "mastery_records",
                    learner_id=learner.id,
                    outcome_id=outcome,
                    score_bps=score,
                    level=next(name for least, name in STAGES if score >= least),
                    evidence_count=self.random.randint(2, 6),
                    last_evidence_at=seen,
                    updated_at=seen,
                )

    def paths(self) -> None:
        """Extra practice for those who need it, and for the learners of the demo accounts."""
        kit, topics = self.kit, self.syllabus
        for course in topics.courses:
            if course.taught.level.age < FROM_AGE:
                continue
            key = course.taught.level.program, course.taught.lesson.subject
            weak = [x for x in course.learners if self.skill(x) < 0.42 or x in kit.focus]
            for learner in weak[:3]:
                id_ = f"lpa-{course.key}-{learner.id.removeprefix('lrn-')}"
                made = at(kit.today - timedelta(self.random.randint(5, 30)), 15, 0)
                steps = [
                    {"id": f"{id_}-{nth + 1}", "order": nth + 1, "kind": "content", "refId": topics.lessons[key][nth],
                     "outcomeId": topics.outcomes[key][nth], "status": ("done", "available", "locked")[nth],
                     "reason": ("Start with the basics.", "The next topic of the class.", "Opens after step two.")[nth]}
                    for nth in range(min(3, len(topics.lessons[key])))
                ]  # fmt: skip
                kit.add(
                    "learning_paths",
                    id=id_,
                    learner_id=learner.id,
                    course_space_id=course.space,
                    source="teacher",
                    assigned_by_staff_profile_id=course.taught.teacher,
                    status="active",
                    steps=steps,
                    created_at=made,
                    updated_at=made,
                )

    def tables(self) -> Tables:
        return self.kit.tables("question_banks", "question_items", "online_tests", "test_attempts", "test_responses",
                               "item_statistics", "mastery_records", "learning_paths")  # fmt: skip
