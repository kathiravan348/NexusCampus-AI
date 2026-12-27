"""Outcomes, syllabus, lesson plans and what is taught so far (M29), with the course content (M30, M31), NEX-912.

The topics of a subject are those of its homework, so a course, its lessons and its homework belong together."""

from collections import defaultdict
from datetime import timedelta
from typing import NamedTuple

from nexus.demo.attendance import at
from nexus.demo.exams import examined, on_roll
from nexus.demo.institutions import Level, Task
from nexus.demo.kit import Kit, instant
from nexus.demo.people import Learner
from nexus.demo.structure import Tables, offering_id, subject_id
from nexus.demo.teaching import Taught

PARTS = ("First part", "Second part", "Third part")
STEPS = (("What we know already", 5, "intro"), ("New topic, with examples", 20, "instruction"),
         ("Exercises in pairs", 15, "practice"))  # fmt: skip
RUBRIC = (("CONTENT", "Content"), ("LANGUAGE", "Language and form"), ("EFFORT", "Own ideas and effort"))
RUBRIC_LEVELS = ("Needs more practice", "Good in most parts", "Clear and complete")


class Course(NamedTuple):
    taught: Taught
    tasks: tuple[Task, ...]
    learners: list[Learner]
    key: str

    @property
    def space(self) -> str:
        return f"csp-{self.key}"


def courses(kit: Kit) -> list[Course]:
    """The courses of this year that have homework, class by class."""
    year, classes, out = kit.years[-1], on_roll(kit.community), []
    for (index, level, section), lessons in examined(kit.school, kit.community).items():
        if index != year.index:
            continue
        for one in lessons:
            subject = one.lesson.subject
            tasks = kit.school.homework.get(f"{one.level.program}:{subject}") or kit.school.homework.get(subject)
            if tasks:
                key = offering_id(kit.school, year, one).removeprefix("off-")
                out.append(Course(one, tasks, classes[index, level, section], key))
    return out


class Syllabus:
    def __init__(self, kit: Kit, all_: list[Course]) -> None:
        self.kit, self.random, self.courses = kit, kit.random("syllabus"), all_
        self.made = at(kit.years[0].starts_on, 10, 0)
        #: (program, subject) → outcomes and lessons, one for each topic.
        self.outcomes: dict[tuple[str, str], list[str]] = {}
        self.lessons: dict[tuple[str, str], list[str]] = {}
        self.topics: dict[tuple[str, str], list[list[str]]] = {}
        self.goals()
        for course in all_:
            self.plans(course)

    def code(self, program: str, subject: str) -> str:
        return f"{self.kit.school.short}-{program}-{subject}".lower()

    def goals(self) -> None:
        kit = self.kit
        frame = kit.add(
            "outcome_frameworks",
            id=f"ofw-{kit.school.short}",
            institution_id=kit.school.institution_id,
            code=f"{kit.school.short.upper()}-LO",
            name="Learning outcomes",
            kind="course_outcomes",
            source="local",
            version="1",
            active=True,
            created_at=self.made,
            updated_at=self.made,
        )
        levels: dict[tuple[str, str], dict[str, Level]] = defaultdict(dict)
        for course in self.courses:
            levels[course.taught.level.program, course.taught.lesson.subject][course.taught.level.code] = (
                course.taught.level
            )
        tasks = {(c.taught.level.program, c.taught.lesson.subject): c.tasks for c in self.courses}
        for order, (key, found) in enumerate(levels.items()):
            code = self.code(*key)
            self.outcomes[key], self.lessons[key] = [], []
            for number, task in enumerate(tasks[key], 1):
                outcome = kit.add(
                    "outcomes",
                    id=f"out-{code}-{number}",
                    framework_id=frame,
                    code=f"{key[0]}-{key[1]}-{number}",
                    statement=f"{task.title}: explains it and uses it alone.",
                    order=order * 10 + number,
                    subject_ids=[subject_id(kit.school, key[1])],
                    year_level_ids=[self.level(one) for one in found.values()],
                    created_at=self.made,
                    updated_at=self.made,
                )
                self.outcomes[key].append(outcome)
                self.lessons[key].append(self.lesson(f"{code}-{number}", task, outcome))
            for level in found.values():
                self.units(key, level, tasks[key])

    def level(self, level: Level) -> str:
        return f"ylv-{self.kit.school.short}-{level.code}".lower()

    def lesson(self, code: str, task: Task, outcome: str) -> str:
        kit, tamil = self.kit, not task.title.isascii()
        words = ("இன்றைய பாடம்", "பயிற்சி") if tamil else ("What this lesson is about", "Try it yourself")
        return kit.add(
            "content_items",
            id=f"cnt-{code}",
            institution_id=kit.school.institution_id,
            kind="lesson",
            title=task.title,
            language="ta-IN" if tamil else "en-IN",
            outcome_ids=[outcome],
            status="published",
            version=1,
            blocks=[
                {"type": "text", "markdown": f"# {task.title}\n\n{words[0]}: {task.title}."},
                {"type": "text", "markdown": f"## {words[1]}\n\n{task.text}"},
            ],
            text_track_asset_ids=[],
            duration_seconds=600,
            ai_assisted=False,
            accessibility={"checkedAt": instant(self.made), "issues": []},
            created_by_profile_id=kit.duty.head.id,
            created_at=self.made,
            updated_at=self.made,
        )

    def units(self, key: tuple[str, str], level: Level, tasks: tuple[Task, ...]) -> None:
        """Three units a year; the topics of the subject are shared out among them."""
        self.topics[level.code, key[1]] = parts = []
        for nth, title in enumerate(PARTS):
            id_ = f"syu-{self.kit.school.short}-{level.code}-{key[1]}-{nth + 1}".lower()
            chosen = [number for number in range(len(tasks)) if number % len(PARTS) == nth]
            topics = [
                {"id": f"{id_}-t{order}", "title": tasks[number].title, "order": order,
                 "outcomeIds": [self.outcomes[key][number]]}
                for order, number in enumerate(chosen, 1)
            ]  # fmt: skip
            if not topics:
                continue
            parts.append([str(topic["id"]) for topic in topics])
            self.kit.add(
                "syllabus_units",
                id=id_,
                subject_id=subject_id(self.kit.school, key[1]),
                year_level_id=self.level(level),
                code=f"{level.code}-{key[1]}-{nth + 1}",
                title=f"{title}: {tasks[chosen[0]].title}",
                order=nth + 1,
                planned_hours=30,
                outcome_ids=[self.outcomes[key][number] for number in chosen],
                topics=topics,
                created_at=self.made,
                updated_at=self.made,
            )

    def plans(self, course: Course) -> None:
        """The first part is taught, the second is on its way. Lesson plans of this fortnight, a few still wait."""
        kit, one, year = self.kit, course.taught, self.kit.years[-1]
        key, parts = (one.level.program, one.lesson.subject), self.topics[one.level.code, one.lesson.subject]
        days = [day for day in year.school_days() if day.isoweekday() < 6]
        coming = next(nth for nth, day in enumerate(days) if day > kit.today)
        last = "submitted" if self.random.random() < 0.08 else "approved"
        for nth, status in enumerate(("delivered", "approved", last)):
            day = days[min(coming - 6 + nth * 5, len(days) - 1)]
            topic = parts[min(1, len(parts) - 1)][0]
            number = self.random.randrange(len(course.tasks))
            made = at(day - timedelta(9), 17, 0)
            if made.date() + timedelta(days=2) >= kit.today:
                status = "submitted"
            seen = made + timedelta(days=2) if status != "submitted" else None
            kit.add(
                "lesson_plans",
                id=f"lpl-{course.key}-{nth + 1}",
                subject_offering_id=f"off-{course.key}",
                staff_profile_id=one.teacher,
                date=day,
                title=course.tasks[number].title,
                topic_ids=[topic],
                outcome_ids=[self.outcomes[key][number]],
                objectives=f"Learners practise: {course.tasks[number].title}.",
                activities=[
                    {"order": n, "title": title, "minutes": minutes, "kind": kind}
                    for n, (title, minutes, kind) in enumerate(STEPS, 1)
                ],
                resources="Textbook, blackboard and the worksheet of the week.",
                source="manual",
                status=status,
                reviewed_by_staff_profile_id=kit.community.staff[1].id if seen else None,
                reviewed_at=seen,
                created_at=made,
                updated_at=seen or made,
            )
        begun = [day for day in days if day < kit.today]
        for part, topics in enumerate(parts):
            for order, topic in enumerate(topics):
                status = "covered" if part == 0 else "in_progress" if part == 1 and order == 0 else "not_started"
                day = begun[min(20 + 15 * order, len(begun) - 1)]
                kit.add(
                    "coverage_entries",
                    id=f"cov-{course.key}-{part}-{order}",
                    subject_offering_id=f"off-{course.key}",
                    topic_id=topic,
                    status=status,
                    covered_on=day if status == "covered" else None,
                    updated_at=at(day, 16, 0),
                )

    def tables(self) -> Tables:
        kit = self.kit
        kit.add("rubrics", id=f"rub-{kit.school.short}", list_order=1, name="Written work", criteria=[
            {"code": code, "label": label,
             "levels": [{"score": n, "descriptor": text} for n, text in enumerate(RUBRIC_LEVELS, 1)]}
            for code, label in RUBRIC
        ])  # fmt: skip
        return kit.tables(
            "rubrics",
            "outcome_frameworks",
            "outcomes",
            "syllabus_units",
            "lesson_plans",
            "coverage_entries",
            "content_items",
        )
