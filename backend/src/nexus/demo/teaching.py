"""Who teaches what in which year (NEX-894): each class gets its lessons, teachers for them and a class teacher.

Teachers get other classes each year. Nobody stands for more lessons than a week holds, so the timetable can place them.
"""

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from typing import TYPE_CHECKING

from nexus.demo.institutions import Institution, Lesson, Level

if TYPE_CHECKING:
    from nexus.demo.calendar import AcademicYear
    from nexus.demo.people import Staff

Class = tuple[str, str]


@dataclass(frozen=True)
class Taught:
    """One subject of one class in one year; `teacher` is a staff profile."""

    year: int
    level: Level
    section: str
    lesson: Lesson
    teacher: str


@dataclass(frozen=True)
class Teaching:
    lessons: tuple[Taught, ...]
    #: (year, class code, section) → staff profile of the class teacher.
    leaders: dict[tuple[int, str, str], str]

    def of(self, year: int, teacher: str) -> list[Taught]:
        return [one for one in self.lessons if one.year == year and one.teacher == teacher]


def _match(choices: dict[Class, list[str]]) -> dict[Class, str]:
    """One teacher for each class out of its own, nobody twice."""
    class_of: dict[str, Class] = {}

    def place(one: Class, tried: set[str]) -> bool:
        for teacher in choices[one]:
            if teacher in tried:
                continue
            tried.add(teacher)
            if teacher not in class_of or place(class_of[teacher], tried):
                class_of[teacher] = one
                return True
        return False

    for one in choices:
        if not place(one, set()):
            raise LookupError(f"no class teacher is left for {one}")
    return {one: teacher for teacher, one in class_of.items()}


class _Year:
    def __init__(self, school: Institution, year: int, staff: Sequence["Staff"]) -> None:
        self.school, self.year = school, year
        self.load: dict[str, int] = defaultdict(int)
        self.lessons: list[Taught] = []
        self.leaders: dict[Class, str] = {}
        self.pools: dict[tuple[str, str], list[str]] = defaultdict(list)
        for member in staff:
            self.pools[member.job.code, ""].append(member.id)
            if member.expert:
                self.pools[member.job.code, member.expert].append(member.id)
        self.turn: dict[tuple[str, str], int] = defaultdict(lambda: year)

    def give(self, level: Level, section: str, lesson: Lesson, teacher: str) -> None:
        self.load[teacher] += lesson.periods
        self.lessons.append(Taught(self.year, level, section, lesson, teacher))

    def next(self, pool: tuple[str, str]) -> str:
        teacher = self.pools[pool][self.turn[pool] % len(self.pools[pool])]
        self.turn[pool] += 1
        return teacher

    def play(self) -> None:
        classes = [(level, section) for level in self.school.levels for section in level.sections]
        for level, section in classes:
            if level.one_teacher:
                self.leaders[level.code, section] = self.next((level.teachers, ""))
        choices: dict[Class, list[str]] = {}
        for level, section in classes:
            for lesson in level.lessons_of(section):
                if lesson.by == "expert":
                    self.give(level, section, lesson, self.next((lesson.job or level.teachers, lesson.expert)))
            if not level.one_teacher:
                own = set(self.pools[level.teachers, ""])
                here = [x.teacher for x in self.lessons if (x.level, x.section) == (level, section)]
                choices[level.code, section] = [teacher for teacher in here if teacher in own]
        self.leaders |= _match(choices)
        for level, section in classes:
            for lesson in level.lessons_of(section):
                if lesson.by == "leader":
                    self.give(level, section, lesson, self.leaders[level.code, section])
        shared = [(lv, s, x) for lv, s in classes for x in lv.lessons_of(s) if x.by == "shared"]
        # The longest first, each to the teacher with the fewest lessons so far: loads end up nearly equal.
        for level, section, lesson in sorted(shared, key=lambda one: -one[2].periods):
            pool = self.pools[level.teachers, ""]
            self.give(level, section, lesson, min(pool, key=lambda one: (self.load[one], one)))


def teach(school: Institution, years: Sequence["AcademicYear"], staff: Sequence["Staff"]) -> Teaching:
    lessons: list[Taught] = []
    leaders: dict[tuple[int, str, str], str] = {}
    for year in years:
        plan = _Year(school, year.index, staff)
        plan.play()
        lessons += plan.lessons
        leaders |= {(year.index, *one): teacher for one, teacher in plan.leaders.items()}
    return Teaching(tuple(lessons), leaders)
