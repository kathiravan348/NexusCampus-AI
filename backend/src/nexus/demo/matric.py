"""The Matric school of the demo (NEX-888, NEX-894); numbers from `docs/tasks/stage-11/DEMO-DATA.md`, a draft.

A week has 44 periods: eight from Monday to Friday, four on Saturday. The kindergarten goes home after the fifth.
"""

from nexus.demo.institutions import Institution, Job, Lesson, Level, Subject

SUBJECTS = {
    "KTAM": Subject("Tamil letters and stories", "language"),
    "KENG": Subject("English letters and stories", "language"),
    "KNUM": Subject("Numbers and shapes", "core"),
    "KEVS": Subject("The world around us", "core"),
    "KRHY": Subject("Rhymes and music", "activity"),
    "KPLAY": Subject("Play", "activity"),
    "TAM": Subject("Tamil", "language"),
    "ENG": Subject("English", "language"),
    "MAT": Subject("Mathematics", "core"),
    "SCI": Subject("Science", "core"),
    "SOC": Subject("Social Science", "core"),
    "PHY": Subject("Physics", "core"),
    "CHE": Subject("Chemistry", "core"),
    "BIO": Subject("Biology", "core"),
    "CSC": Subject("Computer Science", "core"),
    "ACC": Subject("Accountancy", "core"),
    "COM": Subject("Commerce", "core"),
    "ECO": Subject("Economics", "core"),
    "BMA": Subject("Business Mathematics and Statistics", "core"),
    "ICT": Subject("Computer practice", "activity"),
    "ART": Subject("Art and craft", "activity"),
    "PED": Subject("Physical Education", "activity"),
    "LIB": Subject("Library", "activity"),
    "VAL": Subject("Value education", "activity"),
}
_ICT = Lesson("ICT", 2, "expert", "ICT", job="BTT")
_SPORT = Lesson("PED", 2, "expert", job="PET")
_READING = (Lesson("LIB", 1, "leader"), Lesson("VAL", 1, "leader"))

KINDERGARTEN = (
    *(Lesson(code, 6, "leader") for code in ("KTAM", "KENG", "KNUM")),
    Lesson("KEVS", 3, "leader"),
    *(Lesson(code, 4, "shared") for code in ("KRHY", "KPLAY")),
)
PRIMARY = (
    *(Lesson(code, 8, "leader") for code in ("ENG", "MAT")),
    Lesson("TAM", 8, "shared"),
    Lesson("SCI", 6, "shared"),
    Lesson("SOC", 5, "shared"),
    Lesson("ART", 3, "leader"),
    _ICT,
    _SPORT,
    *_READING,
)
MIDDLE_AND_HIGH = (
    *(Lesson(code, 8, "expert", code) for code in ("TAM", "ENG", "MAT", "SCI")),
    Lesson("SOC", 6, "expert", "SOC"),
    _ICT,
    _SPORT,
    Lesson("LIB", 1, "leader"),
    Lesson("VAL", 1, "leader"),
)
#: The four subjects of each group of Classes 11 and 12, with the teachers who take them.
GROUPS = {
    "BM": (("MAT", "MAT"), ("PHY", "PHY"), ("CHE", "CHE"), ("BIO", "BIO")),
    "CS": (("MAT", "MAT"), ("PHY", "PHY"), ("CHE", "CHE"), ("CSC", "CSC")),
    "CO": (("ACC", "COM"), ("COM", "COM"), ("ECO", "COM"), ("BMA", "MAT")),
}


def _senior(section: str) -> tuple[Lesson, ...]:
    return (
        *(Lesson(code, 6, "expert", code) for code in ("TAM", "ENG")),
        *(Lesson(code, 7, "expert", expert) for code, expert in GROUPS[section[:2]]),
        _SPORT,
        *_READING,
    )


def _levels() -> tuple[Level, ...]:
    kindergarten = [
        Level("KG", code, code, n, ("A", "B"), 30, 3 + n, "KGT", {"": KINDERGARTEN}, one_teacher=True)
        for n, code in enumerate(("LKG", "UKG"), 1)
    ]
    spans = (("PRI", 1, 5), ("MID", 6, 8), ("HIGH", 9, 10))
    classes = [
        Level(
            program=program,
            code=str(n),
            name=f"Class {n}",
            order=n - first + 1,
            sections=("A", "B", "C"),
            size=36,
            age=n + 5,
            teachers="PRT" if n <= 5 else "BTT",
            lessons={"": PRIMARY if n <= 5 else MIDDLE_AND_HIGH},
            one_teacher=n <= 5,
            notes={"C": "Tamil medium"} if n >= 6 else {},
        )
        for program, first, last in spans
        for n in range(first, last + 1)
    ]
    groups = ("BM1", "BM2", "CS1", "CS2", "COM")
    by_group = {section: _senior(section) for section in groups}
    senior = [Level("HSC", str(n), f"Class {n}", n - 10, groups, 40, n + 5, "PGT", by_group) for n in (11, 12)]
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
    subjects=SUBJECTS,
    levels=_levels(),
    jobs=(
        Job("HEAD", "Principal", "Leadership", 1, teaching=True, role="owner"),
        Job("VHEAD", "Vice principal", "Leadership", 1, teaching=True, role="admin"),
        Job("KGT", "Kindergarten teacher", "Kindergarten", 5, teaching=True),
        Job("PRT", "Primary teacher", "Primary", 20, teaching=True),
        Job(
            "BTT",
            "Graduate teacher",
            "Middle and high school",
            28,
            teaching=True,
            experts={"TAM": 5, "ENG": 5, "MAT": 5, "SCI": 5, "SOC": 5, "ICT": 3},
        ),
        Job(
            "PGT",
            "Postgraduate teacher",
            "Higher secondary",
            17,
            teaching=True,
            experts={"TAM": 2, "ENG": 2, "MAT": 3, "PHY": 2, "CHE": 2, "BIO": 2, "CSC": 2, "COM": 2},
        ),
        Job("PET", "Physical education teacher", "Sports", 3, teaching=True),
        Job("OFFICE", "Office assistant", "Office", 6, role="office"),
        Job("ACCT", "Accountant", "Accounts", 3, role="accounts"),
        Job("LAB", "Laboratory assistant", "Laboratories", 3, role="lab"),
        Job("LIB", "Librarian", "Library", 1, role="library"),
        Job("DRIVER", "Bus driver", "Transport", 6, role="transport"),
        Job("ATT", "Bus attendant", "Transport", 6, role="transport"),
        Job("CARE", "Housekeeping and security", "Campus care", 5, role="gate"),
    ),
    without=frozenset({"M34", "M40", "M41", "M42", "M43", "M68", "M71", "M73"}),
)
