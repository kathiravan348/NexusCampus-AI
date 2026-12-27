"""One short description per demo institution (NEX-888). The other nine follow in their tasks."""

from dataclasses import dataclass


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


@dataclass(frozen=True)
class Job:
    code: str
    title: str
    department: str
    count: int
    teaching: bool = False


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
    levels: tuple[Level, ...]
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


def _matric_levels() -> tuple[Level, ...]:
    kindergarten = [Level("KG", code, code, n, ("A", "B"), 30, 3 + n) for n, code in enumerate(("LKG", "UKG"), 1)]
    spans = (("PRI", 1, 5), ("MID", 6, 8), ("HIGH", 9, 10))
    classes = [
        Level(program, str(n), f"Class {n}", n - first + 1, ("A", "B", "C"), 36, n + 5)
        for program, first, last in spans
        for n in range(first, last + 1)
    ]
    groups = ("BM1", "BM2", "CS1", "CS2", "COM")
    senior = [Level("HSC", str(n), f"Class {n}", n - 10, groups, 40, n + 5) for n in (11, 12)]
    return (*kindergarten, *classes, *senior)


MATRIC = Institution(
    key="matric",
    tenant_id="ten-tn-matric",
    name="Vaigai Thendral Matriculation Higher Secondary School",
    short="mat",
    type="k12",
    city="Madurai",
    postal_code="625000",
    domain="vaigaithendral.example.edu",
    programs={
        "KG": ("Kindergarten", "early_years"),
        "PRI": ("Primary, Classes 1 to 5", "school_stage"),
        "MID": ("Middle, Classes 6 to 8", "school_stage"),
        "HIGH": ("High school, Classes 9 and 10", "school_stage"),
        "HSC": ("Higher secondary, Classes 11 and 12", "school_stage"),
    },
    levels=_matric_levels(),
    jobs=(
        Job("HEAD", "Principal", "Leadership", 1, teaching=True),
        Job("VHEAD", "Vice principal", "Leadership", 1, teaching=True),
        Job("KGT", "Kindergarten teacher", "Kindergarten", 5, teaching=True),
        Job("PRT", "Primary teacher", "Primary", 20, teaching=True),
        Job("BTT", "Graduate teacher", "Middle and high school", 28, teaching=True),
        Job("PGT", "Postgraduate teacher", "Higher secondary", 17, teaching=True),
        Job("PET", "Physical education teacher", "Sports", 3, teaching=True),
        Job("OFFICE", "Office assistant", "Office", 6),
        Job("ACCT", "Accountant", "Accounts", 3),
        Job("LAB", "Laboratory assistant", "Laboratories", 3),
        Job("LIB", "Librarian", "Library", 1),
        Job("DRIVER", "Bus driver", "Transport", 6),
        Job("ATT", "Bus attendant", "Transport", 6),
        Job("CARE", "Housekeeping and security", "Campus care", 5),
    ),
    without=frozenset({"M34", "M40", "M41", "M42", "M43", "M68", "M71", "M73"}),
)
INSTITUTIONS = {MATRIC.key: MATRIC}
