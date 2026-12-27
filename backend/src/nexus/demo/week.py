"""Places the lessons of a year in the week (NEX-895): no class and no teacher is in two places at once.

The week is cut into blocks of equal length, e.g. half-days of four periods. Classes and teachers are the two sides of
a graph and each lesson is a line between them; a block, and then a period in it, is a colour. In such a graph as many
colours as the busiest side has lines are always enough (Kőnig, 1916), so a full week always works out. Nobody has to
try and go back.
"""

import random
from collections import Counter, defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

from nexus.demo.institutions import Institution, Week
from nexus.demo.teaching import Taught

#: Arrangements to choose the best from; one takes about 10 ms.
TRIES = 60

type Line = tuple[object, object]


@dataclass(frozen=True)
class Placed:
    taught: Taught
    weekday: int
    #: Index of the period in the bell times of the class's week.
    period: int
    room: str


def colour(lines: Sequence[Line], colours: int) -> list[int]:
    """A colour below `colours` for each line, so that lines which meet have different ones."""
    at: dict[object, dict[int, int]] = defaultdict(dict)
    result = [-1] * len(lines)

    def free(node: object) -> int:
        return next(c for c in range(colours) if c not in at[node])

    for index, (left, right) in enumerate(lines):
        one, two = free(left), free(right)
        if one != two and one in at[right]:
            # Swap the two colours on the path that starts at `right`; it never reaches `left`.
            path, node, wanted = [], right, one
            while (line := at[node].get(wanted)) is not None:
                path.append(line)
                node = lines[line][1] if lines[line][0] == node else lines[line][0]
                wanted = two if wanted == one else one
            for line in path:
                for end in lines[line]:
                    del at[end][result[line]]
            for line in path:
                result[line] = two if result[line] == one else one
                for end in lines[line]:
                    at[end][result[line]] = line
        result[index] = one
        at[left][one] = at[right][one] = index
    return result


def spread(lines: Sequence[Line], blocks: int) -> list[int]:
    """A block for each line, so that each class and each teacher has their lines spread evenly over all blocks. Lines
    of a class that follow each other land in different blocks."""
    seen: dict[object, int] = defaultdict(int)
    parts: list[Line] = []
    for left, right in lines:
        parts.append(((left, seen[left] // blocks), (right, seen[right] // blocks)))
        seen[left] += 1
        seen[right] += 1
    return colour(parts, blocks)


@dataclass
class _Rooms:
    school: Institution
    taken: set[tuple[str, int, int]] = field(default_factory=set)

    def find(self, one: Taught, weekday: int, period: int, practical: bool) -> str:
        """A special room if the lesson wants one and it is free, else the classroom."""
        for code in one.lesson.rooms if practical else ():
            if code in self.school.rooms and (code, weekday, period) not in self.taken:
                self.taken.add((code, weekday, period))
                return code
        return f"{one.level.code}-{one.section}"


def _place(week: Week, taught: list[Taught], rng: random.Random) -> list[tuple[Taught, int, int, int]]:
    """(lesson, weekday, period, how often it came before in this week)"""
    size = len(week.blocks[0])
    # The lessons of a class stay together and in their order; which class comes first changes with each try.
    classes = list(dict.fromkeys((one.level.code, one.section) for one in taught))
    first = dict(zip(classes, rng.sample(range(len(classes)), len(classes)), strict=True))
    ordered = sorted(taught, key=lambda one: first[one.level.code, one.section])
    single = [one for one in ordered for _ in range(one.lesson.periods)]
    lines: list[Line] = [((one.level.code, one.section), one.teacher) for one in single]
    block_of = spread(lines, len(week.blocks))
    order = rng.sample(range(len(week.blocks)), len(week.blocks))
    seen: dict[Any, int] = defaultdict(int)
    placed = []
    for number, block in enumerate(order):
        here = [index for index, found in enumerate(block_of) if found == number]
        slots = rng.sample(week.blocks[block], size)
        for index, slot in zip(here, colour([lines[i] for i in here], size), strict=True):
            one = single[index]
            nth = seen[one.level.code, one.section, one.lesson.subject]
            seen[one.level.code, one.section, one.lesson.subject] += 1
            placed.append((one, *slots[slot], nth))
    return placed


def _repeats(placed: list[tuple[Taught, int, int, int]]) -> int:
    """How often a class has a subject more than twice on one day."""
    days = Counter((one.level.code, one.section, one.lesson.subject, weekday) for one, weekday, _, _ in placed)
    return sum((count - 2) ** 2 for count in days.values() if count > 2)


def timetable(school: Institution, year: int, lessons: Sequence[Taught]) -> list[Placed]:
    rng, rooms = random.Random(f"{school.key}:week:{year}"), _Rooms(school)  # noqa: S311
    result: list[Placed] = []
    busy: set[tuple[str, int, int]] = set()
    for name, week in school.weeks.items():
        taught = [one for one in lessons if one.year == year and one.level.week == name]
        for one, weekday, period, nth in min((_place(week, taught, rng) for _ in range(TRIES)), key=_repeats):
            if (one.teacher, weekday, period) in busy:
                raise LookupError(f"a teacher has lessons in two kinds of week: {name}")
            busy.add((one.teacher, weekday, period))
            room = rooms.find(one, weekday, period, not one.lesson.practicals or nth < one.lesson.practicals)
            result.append(Placed(one, weekday, period, room))
    return result
