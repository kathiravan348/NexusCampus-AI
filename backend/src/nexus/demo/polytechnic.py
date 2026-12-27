"""The polytechnic of the demo (NEX-904): six diplomas in Hosur, 21 classes, 840 students, much workshop."""

from dataclasses import replace

from nexus.demo.campus_plan import Trip
from nexus.demo.college import Courses, Degree
from nexus.demo.college_campus import CAMPUS as COLLEGE_CAMPUS
from nexus.demo.college_life import CollegeLife, Company, Hostel, Interns, Placing, Stay
from nexus.demo.college_plan import HOUSE_WORDS, college_house, college_jobs, college_staff, college_things
from nexus.demo.engineering import ENGINEERING
from nexus.demo.engineering_courses import QUESTIONS
from nexus.demo.house_plan import Thing
from nexus.demo.institutions import Buses, BusLine, Room
from nexus.demo.like import sized_campus
from nexus.demo.matric import MATRIC

_FIRST = (
    "Basic Mathematics@SCI; Applied Physics@SCI; Applied Chemistry@SCI; Communicative English@ENG; Engineering "
    "Drawing@MEC; "
    "Workshop Practice@MEC!WSH,FIT; Science Practicals@SCI!SCL; Computer Practice@COM!CL1,CL2"
)
DEGREES = (
    Degree("DME", "Diploma in Mechanical Engineering", "DME", 2, "MEC", (
        _FIRST,
        "Strength of Materials; Manufacturing Processes; Fluid Power; Measurements; Machine Drawing; Turning "
        "Practice!WSH; "
        "Fitting and Welding!FIT; CAD Practice!CL1,CL2",
        "Thermal Engineering; Industrial Management; CNC Machines; Maintenance?; CNC Practice!CNC; Tool Room "
        "Practice!WSH; "
        "Project work*"), 34_000, age=15, kind="diploma"),
    Degree("DAE", "Diploma in Automobile Engineering", "DAE", 1, "MEC", (
        _FIRST,
        "Automobile Engines; Strength of Materials; Chassis and Body; Auto Electricals@EEE; Vehicle Drawing; "
        "Engine Practice!AUT; Welding Practice!FIT",
        "Electric Vehicles; Transport Management; Vehicle Diagnosis; Two-wheeler Service?; Service Practice!AUT; "
        "Project work*"), 33_000, age=15, kind="diploma"),
    Degree("DEE", "Diploma in Electrical and Electronics Engineering", "DEEE", 1, "EEE", (
        _FIRST,
        "Electrical Circuits; Electrical Machines; Basic Electronics; Measuring Instruments; Wiring Drawing; "
        "Machines Practice!EEL; Wiring Practice!EEL",
        "Power Systems; Control of Motors; Solar Systems; Energy Audit?; Controller Practice!EEL; Project work*"),
        33_000, age=15, kind="diploma"),
    Degree("DEC", "Diploma in Electronics and Communication Engineering", "DECE", 1, "EEE", (
        _FIRST,
        "Electronic Devices; Digital Electronics; Communication Basics; Electrical Circuits; Circuit Drawing; "
        "Devices Practice!ECL; Digital Practice!ECL",
        "Microcontrollers; Mobile Communication; Television and Video; Robotics?; Microcontroller Practice!ECL; "
        "Project work*"), 33_000, age=15, kind="diploma"),
    Degree("DCS", "Diploma in Computer Engineering", "DCSE", 1, "COM", (
        _FIRST,
        "Programming in C; Digital Electronics@EEE; Data Structures; Operating Systems; Web Basics; C "
        "Practice!CL1,CL2; "
        "Web Practice!CL2,CL1",
        "Database Systems; Computer Networks; Python Programming; Hardware Service?; Network Practice!CL2,CL1; "
        "Project work*"), 36_000, age=15, kind="diploma"),
    Degree("DCE", "Diploma in Civil Engineering", "DCE", 1, "CIV", (
        _FIRST,
        "Construction Materials; Mechanics of Structures; Surveying; Hydraulics; Building Drawing; Survey "
        "Practice!GR1; "
        "Materials Practice!CVL",
        "Estimating; Concrete Structures; Roads and Bridges; Interior Works?; Concrete Practice!CVL; Project work*"),
        32_000, age=15, kind="diploma"),
)  # fmt: skip
COURSES = Courses(DEGREES)
COUNTS = {"HOD": 6, "PET": 2, "OFFICE": 4, "ACCT": 2, "LAB": 7, "LIB": 1, "DRIVER": 3, "ATT": 3, "CARE": 4,
          "NURSE": 0, "COUNSEL": 1, "CANTEEN": 2, "WARDEN": 2, "PLACE": 1}  # fmt: skip
WORDS = {
    "Vaigai Paper": "Thenpennai Paper", "Meenambal Paper": "Border Town Paper", "Pandiya Print": "Rose City Print",
    "Koodal Offset": "Bagalur Road Offset", "Porunai Sports": "Chandira Sports", "Madurai": "Hosur",
    "Practical kit, Physics": "Kit for science practicals", "Practical kit, Chemistry": "Raw material for fitting",
    **HOUSE_WORDS,
}  # fmt: skip
ROOMS = {
    "CL1": Room("Computer laboratory 1", "lab", 42),
    "CL2": Room("Computer laboratory 2", "lab", 42),
    "SCL": Room("Science laboratory", "lab", 42),
    "WSH": Room("Machine shop", "lab", 42),
    "FIT": Room("Fitting and welding shop", "lab", 42),
    "CNC": Room("CNC laboratory", "lab", 30),
    "AUT": Room("Automobile workshop", "lab", 42),
    "EEL": Room("Electrical laboratory", "lab", 42),
    "ECL": Room("Electronics laboratory", "lab", 42),
    "CVL": Room("Concrete laboratory", "lab", 42),
    "LIB": Room("Library", "library", 60),
    "GR1": Room("Sports ground", "sports", 120),
    "GR2": Room("Volleyball court", "sports", 60),
    "IND": Room("Indoor games room", "sports", 50),
    "HALL": Room("Seminar hall", "hall", 300),
}
_PLACE = (12.7100, 77.8600)
#: Real places and roughly where they are; the polytechnic itself stands nowhere.
_WAYS = (
    ("Krishnagiri", ("Krishnagiri", 12.520, 78.210), ("Shoolagiri", 12.670, 78.010), ("Zuzuvadi", 12.770, 77.800)),
    ("Denkanikottai", ("Denkanikottai", 12.530, 77.790), ("Kelamangalam", 12.600, 77.850), (
        "Mathigiri", 12.690, 77.810)),
    ("Bagalur", ("Berigai", 12.800, 77.970), ("Bagalur", 12.830, 77.870), ("Hosur bus stand", 12.735, 77.830)),
)  # fmt: skip

_METAL, _POWER = ("DME", "DAE"), ("DEE", "DEC")
COMPANIES = (
    Company("Kurinji Motors", "Automotive", (*_METAL, *_POWER), ("Technician apprentice",), (170, 210), 0.45, 50),
    Company("Vetri Machine Tools", "Manufacturing", ("DME",), ("CNC operator", "Tool room "
    "trainee"), (180, 230), 0.4, 55),
    Company("Minnal Circuits", "Electronics", _POWER, ("Assembly technician",), (170, 220), 0.4, 50),
    Company("Kuyil Mobility", "Electric vehicles", (*_METAL, *_POWER), ("Service technician",), (190, 250), 0.25, 58),
    Company("Paalai Constructions", "Construction", ("DCE",), ("Site supervisor",), (160, 200), 0.6, 50),
    Company("Thaamarai Tech Services", "IT services", ("DCS", "DEC"), ("Support technician",), (180, 230), 0.4, 50),
    Company("Marudham Pumps", "Manufacturing", (*_METAL, "DEE"), ("Junior technician",), (160, 200), 0.35, 50),
    Company("Ilaignar Staffing", "Services", (), ("Trainee",), (130, 150), 0.1, 50),
)  # fmt: skip
_SHOP = (("Safety training; watched the shift.", "Shoes, glasses and gloves before the first step."),
         ("Cleaned and set a machine with the operator.", "Setting takes longer than cutting."),
         ("Made parts and measured each tenth.", "Why the gauge is checked in the morning."),
         ("Wrote the shift report.", "Numbers first, then words."))  # fmt: skip
INTERNS = Interns(
    stays=(
        Stay(tuple(f"{one.code}2" for one in DEGREES), "industrial_training", 2, 44, 1),
        Stay(tuple(f"{one.code}3" for one in DEGREES),
            "apprenticeship", 10, 20, 4, begins=16, stipend=8_000, share=0.5),
    ),
    hosts={"MEC": ("Kurinji Motors", "Vetri Machine Tools", "Marudham Pumps"), "EEE": ("Minnal Circuits",
        "Sudar Power Works"),
           "COM": ("Thaamarai Tech Services", "Oli Networks"), "CIV": ("Paalai Constructions",
               "Neithal Infrastructure")},
    roles={"MEC": ("Workshop trainee", "Quality trainee"), "EEE": ("Assembly trainee", "Wiring trainee"),
           "COM": ("Support trainee",), "CIV": ("Site trainee",)},
    weeks={
        "MEC": _SHOP, "EEE": _SHOP,
        "COM": (("Set up ten computers.", "Labels save time."), ("Laid network cables with the team.", "Testing each "
        "plug."),
                ("Answered calls of users.", "Asking what was on the screen."), ("Wrote a guide with photos.",
                    "One step, one picture.")),
        "CIV": (("Safety training and tour of the site.", "Where to stand and where not."),
                ("Checked steel before concreting.", "Reading the bar list."),
                ("Made test cubes.", "Three layers, 35 strokes each."), ("Wrote the daily report.", "Counting bags at "
                "the gate.")),
    },
)  # fmt: skip

_ROAD = ("Traffic at the bus stop", 2, 4, "Leave the bus on the side of the path, one teacher at each door.")
_MACHINES = ("Moving machines", 2, 5, "Stay on the marked path; shoes, helmet and hair tied back.")


def _visit(title: str, place: str, level: str, day: int, see: str) -> Trip:
    return Trip(title, place, level, day, "08:30", "16:30", 260,
                (("08:30", "Main gate", "Get on the bus"), ("10:00", "Plant", see), ("13:00", "Canteen of the "
                "plant", "Lunch"),
                 ("16:15", "Main gate", "Back at the college")), (_ROAD, _MACHINES), "industrial_visit")  # fmt: skip


THINGS = college_things(
    (("Main block", 28_000_000, 26), ("Workshops", 19_000_000, 21), ("Hostel", 9_000_000, 12)),
    ("CL1", "CL2"),
    (
        Thing("LATHE", "Lathe", "lab", 310_000, 180, ("WSH",), each=12, ages=(18, 9, 5), fates=((2, "under_repair"),)),
        Thing("WELD", "Welding set", "lab", 42_000, 96, ("FIT",), each=8, ages=(9, 4)),
        Thing("CNCM", "CNC machine", "lab", 1_650_000, 120, ("CNC",), each=2, ages=(6, 3)),
        Thing("ENGINE", "Engine for practice", "lab", 85_000, 120, ("AUT",), each=5, ages=(11, 6)),
        Thing("MOTOR", "Test bench for motors", "lab", 140_000, 144, ("EEL",), each=4, ages=(12, 5)),
        Thing("OSC", "Oscilloscope", "lab", 28_000, 96, ("ECL",), each=10, ages=(7, 3)),
    ),
    len(_WAYS),
)  # fmt: skip

POLYTECHNIC = replace(
    ENGINEERING,
    key="polytechnic",
    tenant_id="ten-tn-polytechnic",
    name="Thenpennai Chudar Polytechnic College",
    short="pol",
    type="voc",
    city="Hosur",
    postal_code="635000",
    domain="thenpennaichudar.example.edu",
    programs=COURSES.programs,
    subjects=COURSES.subjects,
    rooms=ROOMS,
    levels=COURSES.levels,
    fees={
        level.code: {"TUI": one.fee * 13 // 10 - 9_500, "LAB": 6_000, "EXAM": 2_000, "LIBR": 1_500}
        for one in DEGREES
        for level in COURSES.levels
        if level.track == one.code
    },
    buses=Buses(
        lines=tuple(BusLine(name, tuple(stops), _PLACE) for name, *stops in _WAYS),
        seats=54,
        fee=13_000,
        share=0.17,
        programs=frozenset(COURSES.programs),
    ),
    examined=frozenset(COURSES.programs),
    homework=COURSES.homework(),
    questions=COURSES.questions(
        {
            **{code: QUESTIONS[code] for code in ("MEC", "EEE", "CIV", "ENG")},
            "SCI": QUESTIONS["PHY"],
            "COM": QUESTIONS["CSE"],
        }
    ),
    jobs=college_jobs(COURSES.faculty(), COUNTS, (19_000, 34_000)),
    staff_plan=college_staff(("MEC", "SCI", "EEE"), ("Science", "Electric Vehicles"), WORDS),
    house=college_house(WORDS, 0.6, 0.55, THINGS, {"lab": "WSH", "computers": "CL1"}),
    campus=replace(
        sized_campus(COLLEGE_CAMPUS, 0.55),
        nurse="OFFICE",
        clubs=tuple(replace(one, size=max(12, one.size // 2), from_age=15) for one in COLLEGE_CAMPUS.clubs),
        teams=tuple(replace(one, ages=(15, 21)) for one in COLLEGE_CAMPUS.teams),
        borrow_from=15,
        fitness_ages=(15, 15),
        trips=(
            _visit("Visit to a two-wheeler plant", "Two-wheeler plant near Hosur", "DAE2", 58, "Assembly line"),
            _visit("Visit to a machine tool plant", "Machine tool plant, Hosur", "DME2", 96, "From casting to machine"),
            _visit("Visit to a ready-mix plant", "Concrete plant near Shoolagiri", "DCE2", 131, "Mixing and testing"),
        ),
    ),
    colours=("#5C4A12", "#E3CF8B"),
    siblings=0.04,
    without=(MATRIC.without | {"M37"}) - {"M42", "M53", "M67", "M68"},
    college=CollegeLife(
        hostel=Hostel(0.16, 32_000, (("Block A, men", "male"), ("Block B, women", "female")), floors=2),
        placing=Placing(COMPANIES),
        interns=INTERNS,
        shown="DCS3",
    ),
)
