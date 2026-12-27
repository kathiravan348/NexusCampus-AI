"""Tests and exams of all three years, and the marks of everyone (M20, M21, NEX-897). `exam_rows.py` writes them."""

import random
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta

from nexus.demo.attendance import Rolls, at
from nexus.demo.calendar import AcademicYear
from nexus.demo.institutions import Exam, Institution
from nexus.demo.people import Community, Learner, Place
from nexus.demo.structure import Row, group_id, offering_id, subject_id
from nexus.demo.teaching import Taught

#: Subjects of these kinds have papers; games, art and library do not.
EXAMINED = frozenset({"core", "language"})
#: Classes that still enter the marks of the last test, next to those of the demo's teacher.
STILL_MARKING = 5
RECHECKS = (
    ("requested", "My total does not match the marks beside the answers."),
    ("requested", "Question 14 seems not to be counted."),
    ("in_review", "I answered both choices; please count the better one."),
    ("changed", "The last page was not marked."),
    ("unchanged", "I expected a higher mark in the essay."),
    ("unchanged", "Please check the steps of question 21 again."),
    ("rejected", "Please look at the paper once more."),
)


@dataclass(frozen=True)
class Held:
    """One exam of one year, with the day of each paper; the nth paper of every class is on the nth day."""

    year: AcademicYear
    exam: Exam
    days: tuple[date, ...]

    @property
    def key(self) -> str:
        return f"{self.year.starts_on.year}-{self.exam.code}".lower()


@dataclass(frozen=True)
class Paper:
    held: Held
    taught: Taught
    day: date
    offering: str
    #: published, marking or, for an exam to come, draft.
    status: str

    @property
    def assessment(self) -> str:
        return f"asm-{self.offering.removeprefix('off-')}-{self.held.exam.code}".lower()

    @property
    def id(self) -> str:
        return self.assessment.replace("asm-", "exp-", 1)


@dataclass
class Exams:
    held: list[Held]
    papers: list[Paper]
    #: Paper → learner → marks; `None` was absent; a learner without an entry is not marked yet.
    marks: dict[str, dict[str, int | None]]
    #: Requests to look at a paper once more.
    rechecks: list[Row] = field(default_factory=list)

    def averages(self) -> dict[str, float]:
        """Learner → percent over all large exams that are marked."""
        found = defaultdict[str, list[float]](list)
        for paper in self.papers:
            if paper.held.exam.official:
                for learner, value in self.marks.get(paper.id, {}).items():
                    if value is not None:
                        found[learner].append(100 * value / paper.held.exam.marks)
        return {learner: sum(values) / len(values) for learner, values in found.items()}


def examined(school: Institution, community: Community) -> dict[tuple[int, str, str], list[Taught]]:
    """(year, class, section) → what is examined there, in the order of the papers."""
    found: dict[tuple[int, str, str], list[Taught]] = defaultdict(list)
    for one in community.teaching.lessons:
        if one.level.program in school.examined and school.subjects[one.lesson.subject].kind in EXAMINED:
            found[one.year, one.level.code, one.section].append(one)
    order = list(school.subjects)
    for papers in found.values():
        papers.sort(key=lambda one: order.index(one.lesson.subject))
    return dict(found)


def on_roll(community: Community) -> dict[tuple[int, str, str], list[Learner]]:
    """The learners of each class in the order of their roll numbers."""
    classes: dict[tuple[int, str, str], list[Learner]] = defaultdict(list)
    for one in community.learners:
        for place in one.places:
            classes[place.year, place.level.code, place.section].append(one)
    return {key: sorted(rows, key=lambda one: (one.name.latin, one.id)) for key, rows in classes.items()}


def held(school: Institution, years: tuple[AcademicYear, ...], papers: int, today: date) -> list[Held]:
    """Every exam of the finished years and of this one, up to the next to come."""
    found = []
    for year in years:
        for exam in school.exams:
            term = year.terms[exam.term]
            days = [day for day in year.school_days() if term.starts_on <= day <= term.ends_on]
            if exam.week:
                days = [day for day in days if day >= term.starts_on + timedelta(7 * exam.week)][:papers]
            else:
                # The last week of a term is free for the marks.
                days = [day for day in days if day <= term.ends_on - timedelta(7)][-papers:]
            found.append(Held(year, exam, tuple(days)))
    past = [one for one in found if one.days[-1] < today]
    ahead = [one for one in found if one.days[-1] >= today]
    return [*past, *ahead[:1]]


class _Marks:
    """How well someone does: a level of their own, better or worse in some subjects, and the luck of the day."""

    def __init__(self, school: Institution, rolls: Rolls) -> None:
        self.random = random.Random(f"{school.key}:marks")  # noqa: S311
        self.general: dict[str, float] = {}
        self.special: dict[tuple[str, str], float] = {}
        self.away = {(row["learner_id"], row["session_id"]) for row in rolls.exceptions if row["status"] != "late"}

    def percent(self, learner: str, subject: str, exam: Exam) -> float:
        rng = self.random
        if learner not in self.general:
            self.general[learner] = min(95.0, max(41.0, rng.gauss(68, 13)))
        if (learner, subject) not in self.special:
            self.special[learner, subject] = rng.gauss(-3 if subject in ("MAT", "PHY", "ACC") else 1, 6)
        value = self.general[learner] + self.special[learner, subject] + rng.gauss(0, 5 if exam.official else 8)
        # Everyone who moved up passed the last exam of the year, some at a second try.
        lowest = 35.0 if exam.promotes else 12.0
        return min(99.0, max(lowest, value))


def plan(
    school: Institution,
    years: tuple[AcademicYear, ...],
    community: Community,
    rolls: Rolls,
    today: date,
    teacher: str,
    open_: Place,
) -> Exams:
    """`teacher` signs in to the demo and leads the class `open_`: some of the marks of the last test wait for them."""
    subjects, classes = examined(school, community), on_roll(community)
    if not subjects:
        return Exams([], [], {})
    all_held = held(school, years, max(map(len, subjects.values())), today)
    done = [one for one in all_held if one.days[-1] < today]
    luck, rng = _Marks(school, rolls), random.Random(f"{school.key}:exams")  # noqa: S311
    keys = [key for key in subjects if key[0] == years[-1].index]
    slow = {(years[-1].index, open_.level.code, open_.section), *rng.sample(keys, STILL_MARKING)}
    papers: list[Paper] = []
    marks: dict[str, dict[str, int | None]] = {}
    for one in all_held:
        for key, lessons in subjects.items():
            if key[0] != one.year.index:
                continue
            for taught, day in zip(lessons, one.days, strict=False):
                waits = one is done[-1] and (taught.teacher == teacher or (key in slow and rng.random() < 0.4))
                status = "draft" if one not in done else "marking" if waits else "published"
                paper = Paper(one, taught, day, offering_id(school, one.year, taught), status)
                papers.append(paper)
                if status == "draft":
                    continue
                roll = f"ats-{group_id(school, one.year, *key[1:]).removeprefix('clg-')}-{day:%m%d}"
                full, entered = one.exam.marks, marks.setdefault(paper.id, {})
                learners = classes[key]
                for n, learner in enumerate(learners):
                    if waits and n >= len(learners) * 0.6:
                        break
                    percent = luck.percent(learner.id, taught.lesson.subject, one.exam)
                    entered[learner.id] = None if (learner.id, roll) in luck.away else round(percent * full / 100)
    made = Exams(all_held, papers, marks)
    made.rechecks = _rechecks(school, made, today)
    return made


def _rechecks(school: Institution, made: Exams, today: date) -> list[Row]:
    """Requests about the last exam. A changed mark also stands in the gradebook."""
    rng = random.Random(f"{school.key}:rechecks")  # noqa: S311
    last = [one for one in made.held if one.exam.official and one.days[-1] < today][-1]
    papers = rng.sample([one for one in made.papers if one.held is last], len(RECHECKS))
    rows = []
    for n, (paper, (status, reason)) in enumerate(zip(papers, RECHECKS, strict=True), 1):
        marks = made.marks[paper.id]
        learner = rng.choice([key for key, value in marks.items() if value is not None and 35 <= value < 85])
        old = marks[learner]
        assert old is not None
        new = old + 6 if status == "changed" else None
        if new is not None:
            marks[learner] = new
        asked = at(last.days[-1] + timedelta(12 + n), 17, 5 * n)
        rows.append(
            {
                "id": f"rvr-{school.short}-{n}",
                "tenant_id": school.tenant_id,
                "exam_paper_id": paper.id,
                "learner_id": learner,
                "reason": reason,
                "status": status,
                "old_marks": old,
                "new_marks": new,
                "created_at": asked,
                "updated_at": asked if status == "requested" else asked + timedelta(3),
            }
        )
    return rows


def subject_of(school: Institution, paper: Paper) -> tuple[str, str]:
    code = paper.taught.lesson.subject
    return subject_id(school, code), school.subjects[code].name
