"""The engineering college of the demo (NEX-902): ten courses in Coimbatore, 90 classes, 3,540 students.

Two placement seasons, internships in the holidays, a hostel, credits and theses. All firms and results are invented.
"""

from dataclasses import replace

from nexus.demo import college
from nexus.demo.campus_plan import Trip
from nexus.demo.college_campus import CAMPUS as COLLEGE_CAMPUS
from nexus.demo.college_life import HOSTEL, CollegeLife, Company, Hostel, Interns, Placing, Stay
from nexus.demo.college_plan import HOUSE_WORDS, college_house, college_jobs, college_staff, college_things
from nexus.demo.engineering_courses import COURSES, DEGREES, QUESTIONS
from nexus.demo.house_plan import Thing
from nexus.demo.institutions import Buses, BusLine, Institution, Room
from nexus.demo.like import sized_campus
from nexus.demo.matric import MATRIC

FACULTY = COURSES.faculty()
COUNTS = {"HOD": 9, "PET": 7, "OFFICE": 16, "ACCT": 7, "LAB": 18, "LIB": 4, "DRIVER": 12, "ATT": 10, "CARE": 14,
          "NURSE": 1, "COUNSEL": 2, "CANTEEN": 6, "WARDEN": 6, "PLACE": 3}  # fmt: skip
WORDS = {
    "Vaigai Paper": "Noyyal Paper", "Thendral Stationery": "Siruvani Stationery", "Meenambal Paper": "Kovai Paper",
    "Pandiya Print": "Textile City Print", "Koodal Offset": "Race Course Offset", "Porunai Sports": "Anaimalai Sports",
    "Practical kit, Physics": "Kit for electronics", "Practical kit, Chemistry": "Kit for materials testing",
    "Madurai": "Coimbatore", **HOUSE_WORDS,
}  # fmt: skip

ROOMS = {
    **{f"CL{n}": Room(f"Computer laboratory {n}", "lab", 44) for n in range(1, 6)},
    "PHL": Room("Physics laboratory", "lab", 44),
    "CHL": Room("Chemistry laboratory", "lab", 44),
    "ECL": Room("Electronics laboratory", "lab", 44),
    "ECM": Room("Embedded systems laboratory", "lab", 44),
    "EEL": Room("Electrical machines laboratory", "lab", 44),
    "MEL": Room("Thermal and fluids laboratory", "lab", 44),
    "WSH": Room("Workshop", "lab", 60),
    "CVL": Room("Concrete and soil laboratory", "lab", 44),
    "LIB": Room("Central library", "library", 240),
    "GR1": Room("Sports ground", "sports", 200),
    "GR2": Room("Basketball and volleyball courts", "sports", 120),
    "IND": Room("Indoor stadium", "sports", 160),
    "HALL": Room("Auditorium", "hall", 1_200),
}
_PLACE = (10.9360, 76.9560)
#: Real parts of the town and roughly where they are; the college itself stands nowhere.
_WAYS = (
    ("Mettupalayam Road", ("Thudiyalur", 11.078, 76.942), ("Saibaba Colony", 11.024, 76.944), (
        "Ukkadam", 10.988, 76.961)),
    ("Sathy Road", ("Saravanampatti", 11.079, 77.000), ("Ganapathy", 11.038, 76.978), ("Gandhipuram", 11.017, 76.967)),
    ("Avinashi Road", ("Kalapatti", 11.068, 77.040), ("Peelamedu", 11.030, 77.010), ("Lakshmi Mills", 11.012, 76.985)),
    ("Trichy Road", ("Sulur", 11.026, 77.126), ("Singanallur", 10.998, 77.030), ("Ramanathapuram", 10.997, 76.995)),
    ("Pollachi", ("Pollachi", 10.658, 77.008), ("Kinathukadavu", 10.817, 77.018), ("Eachanari", 10.920, 76.980)),
    ("Palladam", ("Palladam", 10.990, 77.286), ("Irugur", 11.018, 77.066), ("Podanur", 10.965, 76.986)),
    ("Vadavalli", ("Vadavalli", 11.025, 76.905), ("R S Puram", 11.008, 76.950), ("Selvapuram", 10.985, 76.935)),
    ("Perur", ("Thondamuthur", 10.990, 76.840), ("Perur", 10.970, 76.915), ("Kuniyamuthur", 10.955, 76.949)),
    ("Annur", ("Annur", 11.233, 77.105), ("Kovilpalayam", 11.145, 77.040), ("Kavundampalayam", 11.046, 76.949)),
    ("Tiruppur", ("Tiruppur", 11.108, 77.341), ("Avinashi", 11.193, 77.268), ("Ondipudur", 11.005, 77.060)),
)  # fmt: skip


def fees_of(total: int) -> dict[str, int]:
    return {"TUI": total - 21_000, "LAB": 12_000, "EXAM": 5_000, "LIBR": 4_000}


_IT, _CORE = ("CSE", "ITE", "ADS", "MCS"), ("ECE", "EEE", "MVL")
COMPANIES = (
    Company("Nilavan Software", "Software", (), ("Graduate trainee", "Software engineer"), (360, 450), 0.34),
    Company("Kadalmani Systems", "Software", _IT, ("Software developer",), (600, 850), 0.13, 72),
    Company("Vaanavil Analytics", "Data", _IT, ("Data analyst", "Data engineer"), (550, 720), 0.15, 70),
    Company("Thaamarai Tech Services", "IT services", (), ("Associate engineer",
        "Support engineer"), (330, 400), 0.4, 55),
    Company("Kurinji Motors", "Automotive", ("MEC", "EEE", "ECE"), ("Production engineer", "Quality engineer"),
            (380, 520), 0.24),
    Company("Marudham Pumps", "Manufacturing", ("MEC", "EEE"), ("Design trainee",
        "Service engineer"), (300, 420), 0.32, 55),
    Company("Neithal Infrastructure", "Construction", ("CIV", "MSE"), ("Site engineer", "Planning "
    "engineer"), (320, 460), 0.4, 55),
    Company("Sudar Power Works", "Energy", ("EEE", "ECE", "MEC"), ("Project engineer",), (360, 480), 0.2),
    Company("Minnal Circuits", "Electronics", _CORE, ("Test engineer", "Layout engineer"), (420, 640), 0.22, 65),
    Company("Yaazh Cloud", "Software", (*_IT, "ECE"), ("Cloud engineer",), (650, 1_100), 0.07, 76),
    Company("Aruvi Bank Technology", "Banking", (), ("Systems associate",), (420, 520), 0.14, 65),
    Company("Kaanal Robotics", "Automation", ("MEC", "ECE", "EEE"), ("Automation engineer",), (450, 600), 0.14, 68),
    Company("Mugil Consulting", "Consulting", (), ("Analyst",), (480, 600), 0.1, 70),
    Company("Paalai Constructions", "Construction", ("CIV", "MSE"), ("Graduate engineer",), (280, 360), 0.4, 50),
    Company("Kuyil Mobility", "Automotive", ("MEC", "EEE", "ECE", "CSE"), ("Embedded engineer",), (500, 700), 0.1, 70),
    Company("Oli Networks", "Telecom", (*_CORE, "ITE"), ("Network engineer",), (350, 450), 0.26),
    Company("Semmozhi Learning", "Education", (), ("Content engineer", "Trainer"), (300, 380), 0.2, 55),
    Company("Vetri Machine Tools", "Manufacturing", ("MEC",), ("Tool designer",), (320, 420), 0.3, 55),
    Company("Ilaignar Staffing", "Services", (), ("Trainee",), (240, 300), 0.1, 50),
)  # fmt: skip
_LEVELS = tuple(f"{one.code}3" for one in DEGREES if len(one.years) == 4)
INTERNS = Interns(
    stays=(
        Stay(_LEVELS, "internship", 4, 40, 2),
        Stay(("MCS2", "MVL2", "MSE2"), "internship", 14, 36, 6, begins=14, stipend=12_000, share=0.6),
        Stay(("CSE4", "ITE4", "ADS4", "ECE4"), "internship", 12, 24, 4, begins=16, stipend=10_000, share=0.12),
    ),
    hosts={
        "CSE": ("Nilavan Software", "Kadalmani Systems", "Vaanavil Analytics", "Yaazh Cloud", "Thaamarai Tech "
        "Services"),
        "ECE": ("Minnal Circuits", "Oli Networks", "Kuyil Mobility", "Kaanal Robotics"),
        "EEE": ("Sudar Power Works", "Minnal Circuits", "Marudham Pumps"),
        "MEC": ("Kurinji Motors", "Marudham Pumps", "Vetri Machine Tools", "Kaanal Robotics"),
        "CIV": ("Neithal Infrastructure", "Paalai Constructions"),
    },
    roles={
        "CSE": ("Web development intern", "Data intern", "Testing intern"),
        "ECE": ("Embedded systems intern", "Network intern", "Testing intern"),
        "EEE": ("Maintenance intern", "Solar project intern"),
        "MEC": ("Production intern", "Design intern", "Quality intern"),
        "CIV": ("Site intern", "Surveying intern"),
    },
    weeks={
        "CSE": (("Set up the project and read the code.", "How a team shares code and reviews it."),
                ("Built a form and its checks.", "Small steps are easier to test."),
                ("Fixed five errors from the list.", "Reading the log before changing the code."),
                ("Wrote tests and showed the result.", "How to explain my work in five minutes.")),
        "ECE": (("Tested boards on the line.", "Reading a circuit plan of a real product."),
                ("Measured signals with the oscilloscope.", "Why the ground wire matters."),
                ("Wrote a small program for a sensor.", "Timing on a small controller."),
                ("Prepared the report of all tests.", "Writing readings so that others can use them.")),
        "EEE": (("Safety training and a walk through the plant.", "Lock and tag before any work."),
                ("Checked motors with the maintenance team.", "Finding a worn bearing by its sound."),
                ("Helped to wire a panel.", "Colours and numbers of the wires."),
                ("Measured the power use of a hall.", "Where a plant can save energy.")),
        "MEC": (("Followed a part through all machines.", "Order of the steps and why it matters."),
                ("Measured parts with gauges.", "Tolerances on a real drawing."),
                ("Drew a holding device.", "Asking the operator before drawing."),
                ("Compared two tool speeds.", "Cost of a minute on the machine.")),
        "CIV": (("Safety training and reading the site plan.", "Finding a column on the plan and on the site."),
                ("Checked steel before concreting.", "Cover and spacing in practice."),
                ("Took levels with the survey team.", "Closing the traverse on the same day."),
                ("Wrote the daily report.", "Counting cement and cubes exactly.")),
    },
)  # fmt: skip
THESES = {
    "CSE": ("Reading handwritten Tamil with small neural networks", "Saving energy in a shared computing centre",
            "Finding faults in program code with language models", "Private learning across several hospitals"),
    "ECE": ("A low-power amplifier for hearing aids", "Error correction for memory in space",
            "A small processor for sensors in the field", "Testing chips with fewer patterns"),
    "CIV": ("Concrete with ash from sugar mills", "Joints of precast frames under earthquake load",
            "Cracks in bridges found from photos", "Steel fibres in thin floor slabs"),
}  # fmt: skip

_ROAD = ("Traffic at the bus stop", 2, 4, "Leave the bus on the side of the path, one teacher at each door.")
_MACHINES = ("Moving machines", 2, 5, "Stay on the marked path; shoes, helmet and hair tied back.")


def _visit(title: str, place: str, level: str, day: int, see: str) -> Trip:
    return Trip(title, place, level, day, "08:00", "17:30", 450,
                (("08:00", "Main gate", "Get on the bus"), ("10:00", "Reception", "Safety talk"),
                 ("10:30", "Plant", see), ("13:00", "Canteen of the plant", "Lunch"),
                 ("17:15", "Main gate", "Back at the college")), (_ROAD, _MACHINES), "industrial_visit")  # fmt: skip


CAMPUS = replace(
    sized_campus(COLLEGE_CAMPUS, 2.2),
    trips=(
        _visit("Visit to a data centre", "Data centre near Kalapatti", "CSE2", 46, "Cooling, power and racks"),
        _visit("Visit to a motor plant", "Pump and motor plant, Coimbatore", "EEE2", 70, "Winding and test bench"),
        _visit("Visit to a foundry", "Foundry, Coimbatore", "MEC2", 95, "From pattern to casting"),
        _visit("Visit to a dam", "Aliyar dam", "CIV3", 121, "Spillway and measuring points"),
        _visit("Visit to an electronics plant", "Electronics plant near Sulur", "ECE3", 142, "Assembly line"),
        _visit("Visit to a software park", "Software park, Coimbatore", "ITE3", 160, "How teams plan their week"),
    ),
)
THINGS = college_things(
    (("Main block", 145_000_000, 18), ("Laboratory block", 82_000_000, 12), ("Hostel blocks", 96_000_000, 9)),
    ("CL1", "CL2", "CL3", "CL4", "CL5"),
    (
        Thing("LATHE", "Lathe", "lab", 385_000, 180, ("WSH",), each=8, ages=(12, 5), fates=((2, "under_repair"),)),
        Thing("OSC", "Oscilloscope", "lab", 46_000, 96, ("ECL", "ECM"), each=15, ages=(6, 3)),
        Thing("MOTOR", "Test bench for motors", "lab", 210_000, 144, ("EEL",), each=6, ages=(9, 4)),
        Thing("PUMP", "Pump test bench", "lab", 165_000, 144, ("MEL",), each=4, ages=(8,)),
        Thing("UTM", "Testing machine, 1,000 kN", "lab", 1_450_000, 180, ("CVL",), ages=(10,)),
        Thing("TOTAL", "Total station", "lab", 420_000, 96, ("CVL",), each=3, ages=(5, 3)),
        Thing("PRINT3", "3D printer", "lab", 88_000, 60, ("WSH", "MEL"), each=2, ages=(3, 1)),
    ),
    len(_WAYS),
)

ENGINEERING = Institution(
    key="engineering",
    tenant_id="ten-tn-engineering",
    name="Anaimalai Thendral College of Engineering",
    short="eng",
    type="he",
    city="Coimbatore",
    postal_code="641000",
    domain="anaimalaithendral.example.edu",
    programs=COURSES.programs,
    subjects=COURSES.subjects,
    weeks=college.WEEKS,
    rooms=ROOMS,
    levels=COURSES.levels,
    fee_heads={"TUI": "Tuition fee", "LAB": "Laboratory and computer fee", "EXAM": "Exam fee", "LIBR": "Library fee",
               "BUS": "College bus", HOSTEL: "Hostel and food"},
    fees={level.code: fees_of(one.fee) for one in DEGREES for level in COURSES.levels if level.track == one.code},
    buses=Buses(
        lines=tuple(BusLine(name, tuple(stops), _PLACE) for name, *stops in _WAYS),
        seats=54,
        fee=24_000,
        share=0.14,
        programs=frozenset(COURSES.programs),
    ),
    examined=frozenset(COURSES.programs),
    exams=college.EXAMS,
    bands=college.BANDS,
    notices=college.NOTICES,
    talks=college.TALKS,
    homework=COURSES.homework(),
    answers=college.ANSWERS,
    questions=COURSES.questions(QUESTIONS),
    comments=college.COMMENTS,
    jobs=college_jobs(FACULTY, COUNTS, (38_000, 72_000)),
    staff_plan=college_staff(("CSE", "MEC", "ECE"), ("Mechanical Engineering", "Data Science"), WORDS),
    house=college_house(WORDS, 2.2, 5.5, THINGS, {"lab": "MEL", "computers": "CL1"}),
    campus=CAMPUS,
    colours=("#5B2A86", "#D3B4F0"),
    words=college.WORDS,
    one_guardian=0.12,
    siblings=0.03,
    without=(MATRIC.without | {"M37"}) - {"M42", "M53", "M67", "M68"},
    college=CollegeLife(
        hostel=Hostel(0.26, 78_000, (("Kaveri block", "male"), ("Bhavani block", "male"), ("Noyyal block", "female"),
                                     ("Amaravathi block", "female"))),
        placing=Placing(COMPANIES),
        interns=INTERNS,
        theses=THESES,
        shown="CSE4",
    ),
)  # fmt: skip
