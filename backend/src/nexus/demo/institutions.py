"""What a demo institution is made of (NEX-888). Each one is described in a file of its own; `INSTITUTIONS` in
`run.py` lists them."""

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Literal


@dataclass(frozen=True)
class Subject:
    name: str
    #: As in M15: core, elective, language, activity, lab or project.
    kind: str


@dataclass(frozen=True)
class Lesson:
    """A subject in a class, `periods` times a week. It is given by the class teacher, shared out among all teachers of
    the class level, or taken by an `expert` (of another `job` than the level's own teachers, if named)."""

    subject: str
    periods: int
    by: Literal["leader", "shared", "expert"]
    expert: str = ""
    job: str = ""
    #: Special rooms to use when one is free, for the first `practicals` lessons of the week (0: for all).
    rooms: tuple[str, ...] = ()
    practicals: int = 0


@dataclass(frozen=True)
class Bell:
    label: str
    start: str
    end: str
    is_break: bool = False


@dataclass(frozen=True)
class Week:
    """Bell times of one day, and the periods of the week in blocks of equal length: (weekday, index of the bell)."""

    name: str
    bells: tuple[Bell, ...]
    blocks: tuple[tuple[tuple[int, int], ...], ...]

    @property
    def weekdays(self) -> frozenset[int]:
        return frozenset(weekday for block in self.blocks for weekday, _ in block)


@dataclass(frozen=True)
class Room:
    name: str
    #: As in M16: classroom, lab, hall, library, sports, online or other.
    kind: str
    capacity: int


@dataclass(frozen=True)
class Level:
    """One class (year): `sections` with `size` learners each; `age` is the age reached in it."""

    program: str
    code: str
    name: str
    order: int
    sections: tuple[str, ...]
    size: int
    age: int
    #: Code of the job whose staff teach and lead this level.
    teachers: str
    #: Section → its lessons; the entry "" serves every section without one of its own.
    lessons: Mapping[str, tuple[Lesson, ...]]
    #: Which of the institution's weeks these classes have.
    week: str = "school"
    #: The class teacher gives most lessons, as with small children.
    one_teacher: bool = False
    #: Section → what its name adds, e.g. the language it is taught in.
    notes: Mapping[str, str] = field(default_factory=dict)

    def lessons_of(self, section: str) -> tuple[Lesson, ...]:
        return self.lessons[section] if section in self.lessons else self.lessons[""]

    def title(self, section: str) -> str:
        note = self.notes.get(section)
        return f"{self.name} {section} ({note})" if note else f"{self.name} {section}"


@dataclass(frozen=True)
class Job:
    code: str
    title: str
    department: str
    count: int
    teaching: bool = False
    #: Role of everyone with this job; teachers get theirs for the classes they teach.
    role: str = ""
    #: Subject → number of staff who are experts in it.
    experts: Mapping[str, int] = field(default_factory=dict)


@dataclass(frozen=True)
class BusLine:
    """One bus and its way: name, latitude and longitude of each stop, the farthest first, and of the school."""

    name: str
    stops: tuple[tuple[str, float, float], ...]
    school: tuple[float, float]


@dataclass(frozen=True)
class Buses:
    lines: tuple[BusLine, ...]
    seats: int
    #: Rupees a year.
    fee: int
    #: Share of the homes that take the bus.
    share: float
    #: Programs whose hours fit the buses.
    programs: frozenset[str]


@dataclass(frozen=True)
class Institution:
    key: str
    tenant_id: str
    name: str
    short: str
    type: str
    city: str
    postal_code: str
    #: Staff e-mail domain, always below `.example.edu`.
    domain: str
    #: Program code → name and kind (M15).
    programs: dict[str, tuple[str, str]]
    #: Subject code → name and kind.
    subjects: dict[str, Subject]
    weeks: dict[str, Week]
    #: Special rooms by code; every class also has a classroom of its own.
    rooms: dict[str, Room]
    levels: tuple[Level, ...]
    #: Code of each kind of fee and its name; `BUS` is the one of the buses.
    fee_heads: dict[str, str]
    #: Level → kind of fee → rupees a year.
    fees: Mapping[str, Mapping[str, int]]
    buses: Buses
    jobs: tuple[Job, ...]
    #: Modules of the plan that do not fit this institution (`docs/MODULES.md`); all others are switched on.
    without: frozenset[str]

    @property
    def institution_id(self) -> str:
        return f"ins-{self.tenant_id}"

    @property
    def campus_id(self) -> str:
        return f"cmp-{self.short}"

    @property
    def learners(self) -> int:
        return sum(len(level.sections) * level.size for level in self.levels)
