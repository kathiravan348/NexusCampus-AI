"""The university of the demo (NEX-907): four faculties in Chennai, 300 classes, 12,000 students. The full-size test.

Its courses are those of the engineering, arts and nursing colleges, with more classes of each."""

from dataclasses import replace

from nexus.demo import arts, arts_courses, engineering, engineering_courses, nursing
from nexus.demo.campus_plan import Trip
from nexus.demo.college import Courses, Degree
from nexus.demo.college_campus import CAMPUS as COLLEGE_CAMPUS
from nexus.demo.college_life import HOSTEL, CollegeLife, Company, Hostel, Interns, Placing
from nexus.demo.college_plan import HOUSE_WORDS, college_house, college_jobs, college_staff, college_things
from nexus.demo.engineering import ENGINEERING
from nexus.demo.institutions import Buses, BusLine, Room
from nexus.demo.like import sized_campus, told
from nexus.demo.university_research import RESEARCH

#: Course → classes in each year.
_ENGINEERING = {"CSE": 10, "ITE": 5, "ADS": 5, "ECE": 7, "EEE": 3, "MEC": 5, "CIV": 3, "MCS": 1, "MVL": 1, "MSE": 1}
_ARTS = {"BTA": 1, "BEN": 3, "BEC": 3, "BMA": 2, "BPH": 2, "BCH": 2, "BCA": 5, "BCS": 4, "BCM": 6, "BBA": 6, "MTA": 2,
         "MEN": 1, "MCM": 2, "MMA": 1, "MCH": 1}  # fmt: skip
_HEALTH = {"BSN": 2, "BPT": 2, "BML": 1, "BRD": 1}
_MANAGEMENT = Degree("MBA", "Master of Business Administration", "M.B.A.", 4, "COM", (
    "Management and Organisation; Accounting for Managers; Statistics for Managers@MAT; Marketing; Business Law; "
    "Managerial Economics@ECO",
    "Finance; Operations; Business Analytics; Leadership; Family Business?; Project "
    "work*"), 145_000, 40, 21)  # fmt: skip


def _more_rooms(one: Degree) -> Degree:
    """Five more computer laboratories, and a second one of the busiest others."""
    years = one.years
    for name, more in (("CL1", "CL1,CL6"), ("CL2", "CL2,CL7"), ("CL3", "CL3,CL8"), ("PHL", "PHL,PH2"),
                       ("CHL", "CHL,CH2"), ("ECL", "ECL,EC2")):  # fmt: skip
        years = tuple(text.replace(name, more) for text in years)
    return replace(one, years=years)


DEGREES = (
    *(
        _more_rooms(replace(one, sections=sections[one.code], week="college"))
        for courses, sections in (
            (engineering_courses.DEGREES, _ENGINEERING),
            (arts_courses.DEGREES, _ARTS),
            (nursing.DEGREES, _HEALTH),
        )
        for one in courses
        if one.code in sections
    ),
    _MANAGEMENT,
)
COURSES = Courses(DEGREES)
COUNTS = {"HOD": 22, "PET": 24, "OFFICE": 78, "ACCT": 20, "LAB": 62, "LIB": 14, "DRIVER": 18, "ATT": 16, "CARE": 96,
          "NURSE": 5, "COUNSEL": 8, "CANTEEN": 34, "WARDEN": 28, "PLACE": 8}  # fmt: skip
WORDS = {
    "Vaigai Paper": "Palar Paper", "Meenambal Paper": "Guindy Paper", "Pandiya Print": "Coromandel Print",
    "Koodal Offset": "Harbour Offset", "Porunai Sports": "Palar Sports", "Madurai": "Chennai",
    "Practical kit, Physics": "Kit for electronics", "Practical kit, Chemistry": "Kit for materials testing",
    **HOUSE_WORDS,
}  # fmt: skip
ROOMS = {
    **nursing.ROOMS,
    **engineering.ROOMS,
    **{f"CL{n}": Room(f"Computer laboratory {n}", "lab", 44) for n in range(1, 9)},
    "PH2": Room("Physics laboratory 2", "lab", 44),
    "CH2": Room("Chemistry laboratory 2", "lab", 44),
    "EC2": Room("Electronics laboratory 2", "lab", 44),
    "LIB": Room("University library", "library", 600),
    "GR1": Room("Stadium", "sports", 400),
    "GR2": Room("Courts", "sports", 240),
    "IND": Room("Indoor sports complex", "sports", 300),
    "HALL": Room("Convocation hall", "hall", 2_500),
}
_PLACE = (12.8400, 80.0600)
#: Real places and roughly where they are; the university itself stands nowhere.
_WAYS = (
    ("Tambaram", ("Tambaram", 12.925, 80.118), ("Perungalathur", 12.905, 80.097), ("Vandalur", 12.891, 80.081)),
    ("Velachery", ("Velachery", 12.978, 80.221), ("Medavakkam", 12.917, 80.192), ("Kelambakkam", 12.787, 80.220)),
    ("Adyar", ("Adyar", 13.006, 80.257), ("Thoraipakkam", 12.941, 80.233), ("Navalur", 12.846, 80.226)),
    ("Chengalpattu", ("Chengalpattu", 12.692, 79.976), ("Singaperumal Koil", 12.760, 80.003), (
        "Guduvanchery", 12.845, 80.060)),
    ("Porur", ("Porur", 13.036, 80.158), ("Kundrathur", 12.998, 80.097), ("Mannivakkam", 12.890, 80.070)),
    ("T Nagar", ("T Nagar", 13.041, 80.234), ("Guindy", 13.008, 80.220), ("Chromepet", 12.951, 80.140)),
    ("Anna Nagar", ("Anna Nagar", 13.085, 80.210), ("Vadapalani", 13.050, 80.212), ("Pallavaram", 12.967, 80.150)),
    ("Kancheepuram", ("Kancheepuram", 12.834, 79.703), ("Walajabad", 12.790, 79.820), ("Oragadam", 12.830, 79.950)),
    ("Sriperumbudur", ("Sriperumbudur", 12.968, 79.942), ("Padappai", 12.880, 80.020), ("Mudichur", 12.910, 80.070)),
    ("Mamallapuram", ("Mamallapuram", 12.620, 80.194), ("Thiruporur", 12.725, 80.189), ("Mambakkam", 12.835, 80.165)),
    ("Perambur", ("Perambur", 13.110, 80.245), ("Egmore", 13.078, 80.261), ("Saidapet", 13.021, 80.223)),
    ("Maduravoyal", ("Maduravoyal", 13.065, 80.160), ("Poonamallee", 13.048, 80.095), ("Pammal", 12.973, 80.133)),
    ("Maraimalai Nagar", ("Maraimalai Nagar", 12.790, 80.025), ("Potheri", 12.823, 80.040), (
        "Urapakkam", 12.866, 80.070)),
    ("Tindivanam", ("Tindivanam", 12.234, 79.650), ("Melmaruvathur", 12.430, 79.830), ("Madurantakam", 12.510, 79.890)),
)  # fmt: skip

_CODES = {level.code for level in COURSES.levels}
_TRACKS = {one.code for one in DEGREES}


def _firms() -> tuple[Company, ...]:
    """The firms of all three colleges, each once, for the courses that are taught here."""
    found: dict[str, Company] = {}
    for one in (*engineering.COMPANIES[:-1], *arts.COMPANIES[:-1], *nursing.COMPANIES):
        kept = tuple(track for track in one.tracks if track in _TRACKS)
        if one.name in found:
            both = found[one.name]
            wide = not both.tracks or not one.tracks
            found[one.name] = replace(both, tracks=() if wide else tuple(dict.fromkeys((*both.tracks, *kept))))
        elif kept or not one.tracks:
            found[one.name] = replace(one, tracks=kept)
    return tuple(found.values())


_PLANS = (nursing.INTERNS, arts.INTERNS, engineering.INTERNS)
INTERNS = Interns(
    stays=tuple(
        replace(stay, levels=kept)
        for plan in _PLANS
        for stay in plan.stays
        if (kept := tuple(code for code in stay.levels if code in _CODES))
    ),
    hosts={key: found for plan in _PLANS for key, found in plan.hosts.items()},
    roles={key: found for plan in _PLANS for key, found in plan.roles.items()},
    weeks={key: found for plan in _PLANS for key, found in plan.weeks.items()},
)


def _fees(one: Degree) -> dict[str, int]:
    return {"TUI": one.fee * 13 // 10 - 12_000, "LAB": 6_000, "EXAM": 4_000, "LIBR": 2_000}


_CAMPUS = sized_campus(COLLEGE_CAMPUS, 3.4)
_BLOCKS = (("Block 1, men", "male"), ("Block 2, men", "male"), ("Block 3, men", "male"), ("Block 4, men", "male"),
           ("Block 5, men", "male"), ("Block 6, women", "female"), ("Block 7, women", "female"),
           ("Block 8, women", "female"), ("Block 9, women", "female"), ("Block 10, women", "female"))  # fmt: skip
_own = tuple({one.code: one for one in (*nursing.THINGS, *engineering.THINGS) if one.category == "lab"}.values())
THINGS = college_things(
    (("Main block", 420_000_000, 24), ("Engineering blocks", 380_000_000, 19), ("Science block", 160_000_000, 16),
     ("Health sciences block", 140_000_000, 8), ("Hostels", 520_000_000, 11)),
    tuple(f"CL{n}" for n in range(1, 9)),
    _own,
    len(_WAYS),
)  # fmt: skip
_trips: tuple[Trip, ...] = tuple(
    told(
        one,
        {
            "Coimbatore": "Sriperumbudur",
            "Salem": "Chennai",
            "Omalur": "Tambaram",
            "Kalapatti": "Navalur",
            "Sulur": "Oragadam",
            "Aliyar dam": "Sathanur dam",
            "Attur": "Kancheepuram",
        },
    )
    for one in (*engineering.CAMPUS.trips, *nursing.NURSING.campus.trips)
    if one.level in _CODES
)

UNIVERSITY = replace(
    ENGINEERING,
    key="university",
    tenant_id="ten-tn-university",
    name="Palar Thendral University",
    short="uni",
    city="Chennai",
    postal_code="600000",
    domain="palarthendral.example.edu",
    programs=COURSES.programs,
    subjects=COURSES.subjects,
    rooms=ROOMS,
    levels=COURSES.levels,
    fee_heads={**ENGINEERING.fee_heads, "BUS": "University bus", HOSTEL: "Hostel and food"},
    fees={level.code: _fees(one) for one in DEGREES for level in COURSES.levels if level.track == one.code},
    buses=Buses(
        lines=tuple(BusLine(name, tuple(stops), _PLACE) for name, *stops in _WAYS),
        seats=54,
        fee=28_000,
        share=0.055,
        programs=frozenset(COURSES.programs),
    ),
    examined=frozenset(COURSES.programs),
    homework=COURSES.homework(),
    questions=COURSES.questions({**nursing.QUESTIONS, **arts_courses.QUESTIONS, **engineering_courses.QUESTIONS}),
    jobs=college_jobs(COURSES.faculty(), COUNTS, (38_000, 74_000)),
    staff_plan=college_staff(("CSE", "COM", "ECE"), ("Commerce", "Data Science"), WORDS),
    house=college_house(WORDS, 6, 14, THINGS, {"lab": "MEL", "computers": "CL1"}),
    campus=replace(
        _CAMPUS,
        clubs=tuple(replace(one, size=one.size * 3) for one in COLLEGE_CAMPUS.clubs),
        rivals=("Karuvelam University", "Pasumai Hills University", "Vellaru Institute", "Sengodi College"),
        trips=_trips,
    ),
    colours=("#2E3A8C", "#B9C2F7"),
    words={**ENGINEERING.words, "School": "University", "school": "university", "College": "University",
           "college": "university"},
    without=ENGINEERING.without - {"M71"},
    college=CollegeLife(
        hostel=Hostel(0.34, 84_000, _BLOCKS, floors=6),
        placing=Placing(_firms()),
        interns=INTERNS,
        theses=engineering.THESES,
        research=RESEARCH,
        shown="CSE4",
    ),
)  # fmt: skip
