"""The Matric school of the demo (NEX-888, NEX-894); numbers from `docs/tasks/stage-11/DEMO-DATA.md`, a draft.

A week has 44 periods: eight from Monday to Friday, four on Saturday. The kindergarten comes from Monday to Friday and
goes home after the fifth period.
"""

from nexus.demo.institutions import Bell, Buses, BusLine, Institution, Job, Lesson, Level, Room, Subject, Week
from nexus.demo.matric_homework import ANSWERS, COMMENTS, HOMEWORK
from nexus.demo.matric_year import BANDS, EXAMS, NOTICES, TALKS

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
BELLS = (
    Bell("Period 1", "09:00", "09:45"),
    Bell("Period 2", "09:45", "10:30"),
    Bell("Break", "10:30", "10:45", is_break=True),
    Bell("Period 3", "10:45", "11:30"),
    Bell("Period 4", "11:30", "12:15"),
    Bell("Lunch", "12:15", "13:00", is_break=True),
    Bell("Period 5", "13:00", "13:45"),
    Bell("Period 6", "13:45", "14:30"),
    Bell("Period 7", "14:30", "15:15"),
    Bell("Period 8", "15:15", "16:00"),
)
_MORNING, _AFTERNOON = (0, 1, 3, 4), (6, 7, 8, 9)
WEEKS = {
    "school": Week(
        "School day",
        BELLS,
        (
            *(tuple((day, bell) for bell in _MORNING) for day in range(1, 7)),
            *(tuple((day, bell) for bell in _AFTERNOON) for day in range(1, 6)),
        ),
    ),
    "kindergarten": Week(
        "Kindergarten day",
        BELLS[:7],
        tuple(tuple((day, bell) for bell in (*_MORNING, 6)) for day in range(1, 6)),
    ),
}
ROOMS = {
    "CL1": Room("Computer lab 1", "lab", 40),
    "CL2": Room("Computer lab 2", "lab", 40),
    "PHL": Room("Physics lab", "lab", 40),
    "CHL": Room("Chemistry lab", "lab", 40),
    "BIL": Room("Biology lab", "lab", 40),
    "LIB": Room("Library", "library", 60),
    "GR1": Room("Playground, north side", "sports", 120),
    "GR2": Room("Playground, south side", "sports", 120),
    "IND": Room("Indoor games hall", "sports", 80),
    "HALL": Room("Assembly hall", "hall", 600),
}
_COMPUTERS = ("CL1", "CL2")
_ICT = Lesson("ICT", 2, "expert", "ICT", job="BTT", rooms=_COMPUTERS)
_SPORT = Lesson("PED", 2, "expert", job="PET", rooms=("GR1", "GR2", "IND"))
_READING = (Lesson("LIB", 1, "leader", rooms=("LIB",)), Lesson("VAL", 1, "leader"))
#: Two of the lessons of these subjects are practicals.
_LABS = {"PHY": ("PHL",), "CHE": ("CHL",), "BIO": ("BIL",), "CSC": _COMPUTERS}

KINDERGARTEN = (
    *(Lesson(code, 5, "leader") for code in ("KTAM", "KENG", "KNUM")),
    Lesson("KEVS", 3, "leader"),
    Lesson("KRHY", 4, "shared"),
    Lesson("KPLAY", 3, "shared"),
)
PRIMARY = (
    Lesson("ENG", 8, "leader"),
    Lesson("ART", 3, "leader"),
    Lesson("MAT", 8, "leader"),
    *_READING,
    Lesson("TAM", 8, "shared"),
    Lesson("SCI", 6, "shared"),
    Lesson("SOC", 5, "shared"),
    _ICT,
    _SPORT,
)
MIDDLE_AND_HIGH = (
    *(Lesson(code, 8, "expert", code) for code in ("TAM", "ENG", "MAT", "SCI")),
    Lesson("SOC", 6, "expert", "SOC"),
    _ICT,
    _SPORT,
    *_READING,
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
        *(
            Lesson(code, 7, "expert", expert, rooms=_LABS.get(code, ()), practicals=2)
            for code, expert in GROUPS[section[:2]]
        ),
        _SPORT,
        *_READING,
    )


def _levels() -> tuple[Level, ...]:
    kindergarten = [
        Level(
            "KG", code, code, n, ("A", "B"), 30, 3 + n, "KGT", {"": KINDERGARTEN}, week="kindergarten", one_teacher=True
        )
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


FEE_HEADS = {
    "TUI": "Tuition fee",
    "TERM": "Term fee",
    "BOOK": "Books and materials",
    "LAB": "Laboratory and computer fee",
    "BUS": "Bus fee",
}
#: All fees of a year together, in rupees; what the other kinds do not take is tuition.
_TOTAL = {
    "LKG": 20_000,
    "UKG": 20_000,
    **{str(n): 21_000 + n * 1_000 for n in range(1, 6)},
    **{str(n): 22_000 + n * 1_000 for n in range(6, 9)},
    "9": 34_000,
    "10": 36_000,
    "11": 43_000,
    "12": 45_000,
}


def _fees(level: str, total: int) -> dict[str, int]:
    lab = 0 if level.endswith("KG") else 500 if int(level) < 6 else 1_500 if int(level) < 11 else 4_000
    others = {"TERM": 3_000, "BOOK": 1_500 if level.endswith("KG") else 2_500, **({"LAB": lab} if lab else {})}
    return {"TUI": total - sum(others.values()), **others}


_SCHOOL_PLACE = (9.9400, 78.1100)
#: Real parts of the town and roughly where they are; the school itself stands nowhere.
_WAYS = {
    "Thirunagar": (
        ("Thirunagar", 9.874, 78.053),
        ("Thirupparankundram", 9.881, 78.071),
        ("Pasumalai", 9.895, 78.082),
        ("Palanganatham", 9.905, 78.101),
        ("Ellis Nagar", 9.916, 78.106),
    ),
    "Avaniyapuram": (
        ("Avaniyapuram", 9.884, 78.113),
        ("Villapuram", 9.893, 78.124),
        ("Jaihindpuram", 9.906, 78.109),
        ("Teppakulam", 9.911, 78.148),
        ("Anna Nagar", 9.918, 78.145),
    ),
    "Othakadai": (
        ("Othakadai", 9.966, 78.184),
        ("Mattuthavani", 9.944, 78.157),
        ("K K Nagar", 9.935, 78.148),
        ("Goripalayam", 9.929, 78.128),
    ),
    "Samayanallur": (
        ("Samayanallur", 9.975, 78.038),
        ("Paravai", 9.959, 78.068),
        ("Vilangudi", 9.951, 78.093),
        ("Sellur", 9.934, 78.113),
    ),
    "Nagamalai": (
        ("Nagamalai Pudukottai", 9.941, 78.045),
        ("Kochadai", 9.930, 78.085),
        ("Kalavasal", 9.926, 78.094),
        ("Arapalayam", 9.930, 78.101),
    ),
    "Iyer Bungalow": (
        ("Iyer Bungalow", 9.966, 78.140),
        ("Bibikulam", 9.941, 78.130),
        ("Tallakulam", 9.934, 78.131),
        ("Narimedu", 9.936, 78.121),
    ),
}
BUSES = Buses(
    lines=tuple(BusLine(name, stops, _SCHOOL_PLACE) for name, stops in _WAYS.items()),
    seats=54,
    fee=9_000,
    share=0.185,
    programs=frozenset({"PRI", "MID", "HIGH", "HSC"}),
)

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
    weeks=WEEKS,
    rooms=ROOMS,
    levels=_levels(),
    fee_heads=FEE_HEADS,
    fees={level: _fees(level, total) for level, total in _TOTAL.items()},
    buses=BUSES,
    examined=frozenset({"PRI", "MID", "HIGH", "HSC"}),
    exams=EXAMS,
    bands=BANDS,
    notices=NOTICES,
    talks=TALKS,
    homework=HOMEWORK,
    answers=ANSWERS,
    comments=COMMENTS,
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
