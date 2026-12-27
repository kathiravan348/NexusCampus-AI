"""The CBSE school of the demo (NEX-899): 64 classes, 2,400 learners; subjects and grades follow CBSE, a draft.

Its week is the one of the Matric school: 44 periods, and 23 in the kindergarten.
"""

from nexus.demo import matric
from nexus.demo.cbse_plan import CAMPUS, HOUSE, JOBS, NOTICES, STAFF_PLAN
from nexus.demo.cbse_year import BANDS, EXAMS, HOMEWORK, QUESTIONS
from nexus.demo.institutions import Buses, BusLine, Institution, Lesson, Level, Room, Subject
from nexus.demo.matric_homework import ANSWERS, COMMENTS
from nexus.demo.matric_year import TALKS

SUBJECTS = {
    **{code: one for code, one in matric.SUBJECTS.items() if code not in ("COM", "BMA")},
    "HIN": Subject("Hindi", "language"),
    "BST": Subject("Business Studies", "core"),
    "APM": Subject("Applied Mathematics", "core"),
    "INF": Subject("Informatics Practices", "elective"),
    "HIS": Subject("History", "core"),
    "POL": Subject("Political Science", "core"),
    "GEO": Subject("Geography", "core"),
}
#: Rooms that a school does not have are left out.
COMPUTERS = tuple(f"CL{n}" for n in range(1, 11))
ROOMS = {
    **matric.ROOMS,
    "CL3": Room("Computer lab 3", "lab", 40),
    "GR3": Room("Basketball court", "sports", 120),
}
_ICT = Lesson("ICT", 2, "expert", "ICT", job="BTT", rooms=COMPUTERS)
_SPORT = Lesson("PED", 2, "expert", job="PET", rooms=("GR1", "GR2", "GR3", "GR4", "GR5", "IND"))
_READING = (Lesson("LIB", 1, "leader", rooms=("LIB", "LIB2", "LIB3")), Lesson("VAL", 1, "leader"))
_LABS = {"PHY": ("PHL",), "CHE": ("CHL",), "BIO": ("BIL",), "CSC": COMPUTERS, "INF": COMPUTERS}

PRIMARY = (
    Lesson("ENG", 8, "leader"),
    Lesson("ART", 3, "leader"),
    Lesson("MAT", 8, "leader"),
    *_READING,
    *(Lesson(code, periods, "shared") for code, periods in (("TAM", 5), ("HIN", 4), ("SCI", 5), ("SOC", 5))),
    _ICT,
    _SPORT,
)
MIDDLE_AND_HIGH = (
    *(
        Lesson(code, periods, "expert", code)
        for code, periods in (("ENG", 7), ("MAT", 8), ("SCI", 8), ("HIN", 5), ("TAM", 5), ("SOC", 5))
    ),
    _ICT,
    _SPORT,
    *_READING,
)
#: The four subjects of each group of Classes 11 and 12, with the teachers who take them.
GROUPS = {
    "SM": (("MAT", "MAT"), ("PHY", "PHY"), ("CHE", "CHE"), ("CSC", "CSC")),
    "SB": (("BIO", "BIO"), ("PHY", "PHY"), ("CHE", "CHE"), ("MAT", "MAT")),
    "CO": (("ACC", "COM"), ("BST", "COM"), ("ECO", "COM"), ("APM", "MAT")),
    "HU": (("HIS", "HUM"), ("POL", "HUM"), ("GEO", "HUM"), ("ECO", "COM")),
}


def _senior(section: str) -> tuple[Lesson, ...]:
    return (
        Lesson("ENG", 8, "expert", "ENG"),
        *(
            Lesson(code, 7, "expert", expert, rooms=_LABS.get(code, ()), practicals=2)
            for code, expert in GROUPS[section[:2]]
        ),
        Lesson("INF", 4, "expert", "CSC", rooms=_LABS["INF"], practicals=2),
        _SPORT,
        *_READING,
    )


def cbse_levels(
    wings: tuple[tuple[str, int, int], ...],
    kinder: tuple[str, int],
    classes: str,
    sizes: tuple[int, int, int],
    groups: str,
) -> tuple[Level, ...]:
    """LKG to Class 12. `wings`: programme, first and last class; `kinder`, `classes` and `groups`: names of the
    sections; `sizes`: learners in a class up to 5, up to 10 and above."""
    small = [
        Level("KG", code, code, n, tuple(kinder[0]), kinder[1], 3 + n, "KGT", {"": matric.KINDERGARTEN},
              week="kindergarten", one_teacher=True)
        for n, code in enumerate(("LKG", "UKG"), 1)
    ]  # fmt: skip
    middle = [
        Level(program, str(n), f"Class {n}", n - first + 1, tuple(classes), sizes[n > 5], n + 5,
              "PRT" if n <= 5 else "BTT", {"": PRIMARY if n <= 5 else MIDDLE_AND_HIGH}, one_teacher=n <= 5)
        for program, first, last in wings
        for n in range(first, last + 1)
    ]  # fmt: skip
    sections = tuple(groups.split())
    lessons = {section: _senior(section) for section in sections}
    senior = [Level("SSC", str(n), f"Class {n}", n - 10, sections, sizes[2], n + 5, "PGT", lessons) for n in (11, 12)]
    return (*small, *middle, *senior)


TOTAL = {
    "LKG": 48_000,
    "UKG": 48_000,
    **{str(n): 54_000 + n * 2_000 for n in range(1, 9)},
    "9": 76_000,
    "10": 80_000,
    "11": 92_000,
    "12": 96_000,
}


def fees_of(level: str, total: int) -> dict[str, int]:
    lab = 0 if level.endswith("KG") else 1_500 if int(level) < 6 else 3_000 if int(level) < 11 else 7_500
    others = {"TERM": 6_000, "BOOK": 3_000 if level.endswith("KG") else 5_500, **({"LAB": lab} if lab else {})}
    return {"TUI": total - sum(others.values()), **others}


_SCHOOL_PLACE = (11.0000, 76.9720)
#: Real parts of the town and roughly where they are; the school itself stands nowhere.
_WAYS = {
    "Saravanampatti": (("Saravanampatti", 11.079, 77.000), ("Ganapathy", 11.038, 76.978),
                       ("Gandhipuram", 11.017, 76.967)),
    "Kalapatti": (("Kalapatti", 11.068, 77.040), ("Peelamedu", 11.030, 77.010), ("Lakshmi Mills", 11.012, 76.985)),
    "Sulur": (
        ("Sulur", 11.026, 77.126),
        ("Irugur", 11.018, 77.066),
        ("Ondipudur", 11.005, 77.060),
        ("Singanallur", 10.998, 77.030),
        ("Ramanathapuram", 10.997, 76.995),
    ),
    "Kovaipudur": (("Kovaipudur", 10.935, 76.935), ("Kuniyamuthur", 10.955, 76.949), ("Ukkadam", 10.988, 76.961)),
    "Eachanari": (("Eachanari", 10.920, 76.980), ("Kurichi", 10.940, 76.970), ("Podanur", 10.965, 76.986)),
    "Vadavalli": (("Vadavalli", 11.025, 76.905), ("P N Pudur", 11.017, 76.925), ("R S Puram", 11.008, 76.950)),
    "Thudiyalur": (
        ("Thudiyalur", 11.078, 76.942),
        ("Kavundampalayam", 11.046, 76.949),
        ("Saibaba Colony", 11.024, 76.944),
    ),
    "Thondamuthur": (("Thondamuthur", 10.990, 76.840), ("Perur", 10.970, 76.915), ("Selvapuram", 10.985, 76.935)),
}  # fmt: skip

CBSE = Institution(
    key="cbse",
    tenant_id="ten-tn-cbse",
    name="Siruvani Kuyil Senior Secondary School",
    short="cbs",
    type="k12",
    city="Coimbatore",
    postal_code="641000",
    domain="siruvanikuyil.example.edu",
    programs={
        "KG": ("Kindergarten", "early_years"),
        "PRI": ("Primary, Classes 1 to 5", "school_stage"),
        "MID": ("Middle, Classes 6 to 8", "school_stage"),
        "SEC": ("Secondary, Classes 9 and 10", "school_stage"),
        "SSC": ("Senior secondary, Classes 11 and 12", "school_stage"),
    },
    subjects=SUBJECTS,
    weeks=matric.WEEKS,
    rooms=ROOMS,
    levels=cbse_levels(
        (("PRI", 1, 5), ("MID", 6, 8), ("SEC", 9, 10)), ("ABC", 30), "ABCDE", (38, 38, 40), "SMA SBI COM HUM"
    ),
    fee_heads=matric.FEE_HEADS,
    fees={level: fees_of(level, total) for level, total in TOTAL.items()},
    buses=Buses(
        lines=tuple(BusLine(name, stops, _SCHOOL_PLACE) for name, stops in _WAYS.items()),
        seats=54,
        fee=16_000,
        share=0.165,
        programs=frozenset({"PRI", "MID", "SEC", "SSC"}),
    ),
    examined=frozenset({"PRI", "MID", "SEC", "SSC"}),
    exams=EXAMS,
    bands=BANDS,
    notices=NOTICES,
    talks=TALKS,
    homework=HOMEWORK,
    answers=ANSWERS,
    questions=QUESTIONS,
    comments=COMMENTS,
    jobs=JOBS,
    staff_plan=STAFF_PLAN,
    house=HOUSE,
    campus=CAMPUS,
    colours=("#1F5F3B", "#9FD9B5"),
    without=matric.MATRIC.without,
)
