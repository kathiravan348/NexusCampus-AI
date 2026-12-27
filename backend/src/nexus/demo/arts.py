"""The arts and science college of the demo (NEX-903): Tirunelveli, 75 classes in two shifts, 3,000 students."""

from dataclasses import replace

from nexus.demo import college
from nexus.demo.arts_courses import COURSES, DEGREES, QUESTIONS
from nexus.demo.campus_plan import Trip
from nexus.demo.college_campus import CAMPUS as COLLEGE_CAMPUS
from nexus.demo.college_life import HOSTEL, CollegeLife, Company, Hostel, Interns, Placing, Stay
from nexus.demo.college_plan import HOUSE_WORDS, college_house, college_jobs, college_staff, college_things
from nexus.demo.house_plan import Thing
from nexus.demo.institutions import Buses, BusLine, Institution, Room
from nexus.demo.like import sized_campus, told
from nexus.demo.matric import MATRIC

COUNTS = {"HOD": 8, "PET": 4, "OFFICE": 11, "ACCT": 4, "LAB": 8, "LIB": 3, "DRIVER": 5, "ATT": 5, "CARE": 9,
          "NURSE": 1, "COUNSEL": 1, "CANTEEN": 4, "WARDEN": 2, "PLACE": 1}  # fmt: skip
WORDS = {
    "Vaigai Paper": "Nellai Paper", "Meenambal Paper": "Junction Paper", "Pandiya Print": "Bell Tower Print",
    "Koodal Offset": "High Ground Offset", "Porunai Sports": "Palai Sports", "Madurai": "Tirunelveli",
    "Practical kit, Physics": "Kit for physics practicals", "Practical kit, Chemistry": "Kit for chemistry practicals",
    **HOUSE_WORDS,
}  # fmt: skip
ROOMS = {
    **{f"CL{n}": Room(f"Computer laboratory {n}", "lab", 44) for n in range(1, 4)},
    "PHL": Room("Physics laboratory", "lab", 44),
    "CHL": Room("Chemistry laboratory", "lab", 44),
    "LIB": Room("College library", "library", 160),
    "GR1": Room("Sports ground", "sports", 160),
    "GR2": Room("Volleyball and kabaddi courts", "sports", 80),
    "IND": Room("Indoor games hall", "sports", 80),
    "HALL": Room("Auditorium", "hall", 800),
}
_PLACE = (8.7050, 77.7400)
#: Real places and roughly where they are; the college itself stands nowhere.
_WAYS = (
    ("Ambasamudram", ("Ambasamudram", 8.710, 77.450), ("Cheranmahadevi", 8.690, 77.570), (
        "Melapalayam", 8.703, 77.710)),
    ("Valliyur", ("Valliyur", 8.380, 77.610), ("Nanguneri", 8.490, 77.660), ("Moondradaippu", 8.580, 77.690)),
    ("Alangulam", ("Tenkasi", 8.960, 77.310), ("Alangulam", 8.870, 77.500), ("Pettai", 8.730, 77.660)),
    ("Kayathar", ("Kayathar", 8.950, 77.770), ("Gangaikondan", 8.850, 77.780), ("Thachanallur", 8.750, 77.710)),
    ("Srivaikuntam", ("Srivaikuntam", 8.630, 77.910), ("Krishnapuram", 8.660, 77.820), (
        "Palayamkottai", 8.720, 77.730)),
)  # fmt: skip


def fees_of(total: int) -> dict[str, int]:
    return {"TUI": total * 3 // 2 - 6_500, "LAB": 2_500, "EXAM": 2_500, "LIBR": 1_500}


_COMPUTING, _BUSINESS = ("BCA", "BCS", "ECA", "MCS"), ("BCM", "ECM", "BBA", "MCM", "BEC")
COMPANIES = (
    Company("Thaamarai Tech Services", "IT services", (), ("Associate", "Support associate"), (210, 280), 0.3, 55),
    Company("Nilavan Software", "Software", _COMPUTING, ("Junior developer",), (300, 380), 0.18, 68),
    Company("Thamirabarani Finance", "Banking", _BUSINESS, ("Branch trainee",), (240, 300), 0.3),
    Company("Semmozhi Learning", "Education", ("BTA", "BEN", "EEN", "MTA", "MEN", "BMA", "MMA"),
            ("Content writer", "Tutor"), (200, 300), 0.35, 55),
    Company("Mullai Retail", "Retail", (), ("Store trainee",), (190, 240), 0.25, 50),
    Company("Kadal Seafoods Export", "Food", ("BCH", "MCH", "BPH"), ("Quality trainee",), (220, 280), 0.3, 55),
    Company("Aruvi Bank Technology", "Banking", (*_COMPUTING, *_BUSINESS), ("Process associate",), (260, 330), 0.2, 62),
    Company("Vaanavil Analytics", "Data", ("BMA", "MMA", *_COMPUTING), ("Data associate",), (280, 360), 0.14, 70),
    Company("Kathir Publishing", "Media", ("BTA", "MTA", "BEN", "EEN", "MEN"), ("Editorial "
    "trainee",), (200, 260), 0.24),
    Company("Ilaignar Staffing", "Services", (), ("Trainee",), (150, 180), 0.1, 50),
)  # fmt: skip
_OFFICE_WEEKS = (("Sat with each member of the team.", "Who does what in an office."),
                 ("Entered bills and checked them.", "One wrong date costs an hour."),
                 ("Answered calls with a colleague.", "Asking twice before writing down."))  # fmt: skip
_WORDS_WEEKS = (("Read proofs of two chapters.", "Marks of the proof reader."),
                ("Wrote three short texts.", "Short sentences are harder than long ones."),
                ("Talked to a writer and typed the notes.", "Asking open questions."))  # fmt: skip
_LAB_WEEKS = (("Safety training and tour.", "Rules of a laboratory at work."),
              ("Prepared samples.", "Labels first, then samples."),
              ("Wrote down readings for the day report.", "Reading a scale in the same way each time."))  # fmt: skip
_WRITERS, _TRADERS = (
    ("Kathir Publishing", "Semmozhi Learning", "District archive"),
    ("Thamirabarani Finance", "Mullai Retail"),
)
_TESTERS = ("Kadal Seafoods Export", "Water testing station")
INTERNS = Interns(
    stays=(Stay(tuple(f"{one.code}2" for one in DEGREES if len(one.years) == 3), "internship", 3, 36, 2, share=0.8),),
    hosts={"TAM": _WRITERS, "ENG": _WRITERS, "COM": _TRADERS, "ECO": _TRADERS, "MAT": ("Semmozhi Learning", "Vaanavil "
    "Analytics"),
           "CSC": ("Nilavan Software", "Thaamarai Tech Services"), "PHY": _TESTERS, "CHE": _TESTERS},
    roles={"TAM": ("Editorial intern",), "ENG": ("Editorial intern", "Content intern"), "COM": ("Accounts intern",),
           "ECO": ("Survey intern",), "MAT": ("Teaching intern", "Data intern"), "CSC": ("Web intern",
               "Testing intern"),
           "PHY": ("Laboratory intern",), "CHE": ("Laboratory intern",)},
    weeks={"TAM": _WORDS_WEEKS, "ENG": _WORDS_WEEKS, "COM": _OFFICE_WEEKS, "ECO": _OFFICE_WEEKS, "MAT": _OFFICE_WEEKS,
           "CSC": (("Set up the computer and read the code.", "How a team shares code."),
                   ("Changed a page and tested it.", "Small steps are easier to test."),
                   ("Fixed three errors from the list.", "Reading the message before changing the code.")),
           "PHY": _LAB_WEEKS, "CHE": _LAB_WEEKS},
)  # fmt: skip
THESES = {
    "TAM": ("Songs of the harvest in the Thamirabarani valley", "Women in the short stories of the last fifty years",
            "Names of places in old inscriptions", "Children's rhymes and their rhythm"),
    "ENG": ("The sea in Indian novels in English", "Humour in letters of the nineteenth century",
            "How films retell short stories", "Teaching poetry in rural colleges"),
    "COM": ("Digital payments in small shops", "Savings of women's self-help groups", "Costs of a banana farm",
            "How families choose an insurance"),
    "MAT": ("Domination in trees", "Colourings of small graphs", "Fixed points and their uses", "Codes from matrices"),
    "CSC": ("Sorting bus complaints by topic", "Finding plant diseases on photos", "A timetable by local search",
            "Reading water meters with a phone"),
    "CHE": ("Dyes from flowers of the region", "Cleaning water with rice husk", "Oils of the palmyra seed",
            "Corrosion of steel in salt air"),
}  # fmt: skip
_ROAD = ("Traffic at the bus stop", 2, 4, "Leave the bus on the side of the path, one teacher at each door.")
_HEAT = ("Heat", 3, 2, "Caps and water bottles; a rest in the shade every hour.")


def _visit(title: str, place: str, level: str, day: int, see: str, kind: str = "trip") -> Trip:
    return Trip(title, place, level, day, "08:00", "17:00", 380,
                (("08:00", "Main gate", "Get on the bus"), ("10:30", place, see), ("13:00", "Garden", "Lunch"),
                 ("16:45", "Main gate", "Back at the college")), (_ROAD, _HEAT), kind)  # fmt: skip


CAMPUS = replace(
    sized_campus(COLLEGE_CAMPUS, 1.8),
    trips=(
        _visit("Study walk to old inscriptions", "Rock temple near Kalugumalai", "BTA2", 52, "Reading an inscription"),
        _visit(
            "Visit to a food plant",
            "Food plant near Gangaikondan",
            "BCH2",
            84,
            "Tests in the plant",
            "industrial_visit",
        ),
        _visit(
            "Visit to a wind farm", "Wind farm near Panagudi", "BPH2", 112, "From wind to current", "industrial_visit"
        ),
        _visit("Visit to a port", "Port of Thoothukudi", "BCM2", 139, "Papers and customs", "industrial_visit"),
    ),
)
THINGS = college_things(
    (("Main block", 72_000_000, 34), ("Science block", 38_000_000, 15), ("Hostel", 24_000_000, 11)),
    ("CL1", "CL2", "CL3"),
    (
        Thing("SPECTRO", "Spectrometer", "lab", 34_000, 96, ("PHL",), each=8, ages=(9, 4), fates=((2,
            "under_repair"),)),
        Thing("BAL", "Digital balance", "lab", 18_000, 96, ("CHL",), each=6, ages=(7, 3)),
        Thing("HOOD", "Fume cupboard", "lab", 145_000, 120, ("CHL",), each=2, ages=(8,)),
        Thing("STAGE", "Stage lights", "other", 96_000, 96, ("HALL",), ages=(6,)),
    ),
    len(_WAYS),
)  # fmt: skip

ARTS = Institution(
    key="arts",
    tenant_id="ten-tn-arts",
    name="Porunai Nila Arts and Science College",
    short="art",
    type="he",
    city="Tirunelveli",
    postal_code="627000",
    domain="porunainila.example.edu",
    programs=COURSES.programs,
    subjects=COURSES.subjects,
    weeks={code: college.WEEKS[code] for code in ("morning", "evening")},
    rooms=ROOMS,
    levels=COURSES.levels,
    fee_heads={"TUI": "Tuition fee", "LAB": "Laboratory and computer fee", "EXAM": "Exam fee", "LIBR": "Library fee",
               "BUS": "College bus", HOSTEL: "Hostel and food"},
    fees={level.code: fees_of(one.fee) for one in DEGREES for level in COURSES.levels if level.track == one.code},
    buses=Buses(
        lines=tuple(BusLine(name, tuple(stops), _PLACE) for name, *stops in _WAYS),
        seats=54,
        fee=14_000,
        share=0.09,
        programs=frozenset(one.code for one in DEGREES if one.week == "morning"),
    ),
    examined=frozenset(COURSES.programs),
    exams=college.EXAMS,
    bands=college.BANDS,
    notices=told(college.NOTICES, {"Classes begin at 9:00": "Shift I begins at 8:30, shift II at 13:30"}),
    talks=college.TALKS,
    homework=COURSES.homework(),
    answers=college.ANSWERS,
    questions=COURSES.questions(QUESTIONS),
    comments=college.COMMENTS,
    jobs=college_jobs(COURSES.faculty(), COUNTS, (19_000, 36_000), COURSES.faculty(job=college.SECOND)),
    staff_plan=college_staff(("COM", "ENG", "CSC"), ("English", "Computer Science"), WORDS),
    house=college_house(WORDS, 1.6, 1.35, THINGS, {"lab": "PHL", "computers": "CL1"}),
    campus=CAMPUS,
    colours=("#0F5C63", "#9ADBE2"),
    words=college.WORDS,
    one_guardian=0.12,
    siblings=0.05,
    without=(MATRIC.without | {"M37"}) - {"M42", "M53", "M67", "M68"},
    college=CollegeLife(
        hostel=Hostel(0.1, 42_000, (("Pothigai block", "male"), ("Kurinji block", "female"))),
        placing=Placing(COMPANIES),
        interns=INTERNS,
        theses=THESES,
        shown="BCS3",
    ),
)  # fmt: skip
