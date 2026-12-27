"""The nursing and allied health college of the demo (NEX-905): Salem, 18 classes, 652 students, postings in hospitals.

No patient appears anywhere: a posting has a ward, hours and what was learnt, never a person or an illness of one.
"""

from dataclasses import replace

from nexus.demo.campus_plan import Trip
from nexus.demo.college import Courses, Degree
from nexus.demo.college_campus import CAMPUS as COLLEGE_CAMPUS
from nexus.demo.college_life import CollegeLife, Company, Hostel, Interns, Placing, Stay
from nexus.demo.college_plan import HOUSE_WORDS, college_house, college_jobs, college_staff, college_things
from nexus.demo.engineering import ENGINEERING
from nexus.demo.house_plan import Thing
from nexus.demo.institutions import Buses, BusLine, Room
from nexus.demo.like import sized_campus
from nexus.demo.matric import MATRIC
from nexus.demo.question_texts import SCHOOL_QUESTIONS

DEGREES = (
    Degree("BSN", "B.Sc. Nursing", "B.Sc. Nursing", 2, "NUR", (
        "Anatomy and Physiology@MED; Nursing Foundations; Nutrition; Psychology@MED; Communicative English@ENG; "
        "Skills Laboratory I!SKL,SK2; Computer Practice@ENG!CL1",
        "Medical and Surgical Nursing I; Pharmacology@MED; Microbiology@MED; Community Health I; "
        "Skills Laboratory II!SK2,SKL; Microbiology Laboratory@MED!MIC",
        "Medical and Surgical Nursing II; Child Health Nursing; Mental Health Nursing; Nursing Research; Counselling?; "
        "Skills Laboratory III!SKL,SK2",
        "Midwifery; Community Health II; Nursing Management; Emergency Care?; Skills Laboratory IV!SK2,SKL; "
        "Project work*"), 92_000, 44),
    Degree("BPT", "Bachelor of Physiotherapy", "B.P.T.", 1, "PTH", (
        "Anatomy@MED; Physiology@MED; Biomechanics; Communicative English@ENG; Exercise Laboratory!PTL",
        "Exercise Therapy; Electrotherapy; Pathology@MED; Electrotherapy Laboratory!PTL",
        "Orthopaedic Physiotherapy; Sports Physiotherapy; Heart and Lung Rehabilitation; Yoga Therapy?; "
        "Assessment Laboratory!PTL",
        "Neurological Physiotherapy; Community Rehabilitation; Geriatric Care?; Clinic Laboratory!PTL; Project work*"),
        78_000, 30),
    Degree("BML", "B.Sc. Medical Laboratory Technology", "B.Sc. M.L.T.", 1, "ALH", (
        "Anatomy@MED; Physiology@MED; Basic Biochemistry; Communicative English@ENG; Biochemistry Laboratory!MLT",
        "Clinical Biochemistry; Haematology; Microbiology@MED; Haematology Laboratory!MLT; Microbiology "
        "Laboratory@MED!MIC",
        "Histopathology; Blood Bank Technology; Quality in the Laboratory; Molecular Methods?; Pathology "
        "Laboratory!MLT; "
        "Project work*"), 58_000, 30),
    Degree("BRD", "B.Sc. Radiology and Imaging Technology", "B.Sc. Radiology", 1, "ALH", (
        "Anatomy@MED; Physiology@MED; Radiation Physics; Communicative English@ENG; Positioning Laboratory!RAD",
        "Radiographic Technique; Equipment and Care; Radiation Safety; Technique Laboratory!RAD",
        "Ultrasound Basics; CT and MRI Basics; Digital Imaging; Mammography Basics?; Imaging Laboratory!RAD; "
        "Project work*"), 64_000, 30),
)  # fmt: skip
COURSES = Courses(DEGREES)
COUNTS = {"HOD": 4, "PET": 2, "OFFICE": 7, "ACCT": 3, "LAB": 7, "LIB": 2, "DRIVER": 4, "ATT": 4, "CARE": 7,
          "NURSE": 1, "COUNSEL": 1, "CANTEEN": 4, "WARDEN": 4, "PLACE": 1}  # fmt: skip
WORDS = {
    "Vaigai Paper": "Yercaud Road Paper", "Meenambal Paper": "Shevapet Paper", "Pandiya Print": "Steel City Print",
    "Koodal Offset": "Five Roads Offset", "Porunai Sports": "Servarayan Sports", "Madurai": "Salem",
    "Kurinji Lab": "Kurinji Medical", "Practical kit, Physics": "Dressing kit for practice",
    "Practical kit, Chemistry": "Blood pressure set", "Hydrochloric acid, dilute": "Hand disinfectant",
    "Sodium hydroxide": "Cotton wool", "Connecting wire": "Gauze", **HOUSE_WORDS,
}  # fmt: skip
ROOMS = {
    "SKL": Room("Nursing skills laboratory 1", "lab", 46),
    "SK2": Room("Nursing skills laboratory 2", "lab", 46),
    "MIC": Room("Microbiology laboratory", "lab", 46),
    "MLT": Room("Clinical laboratory", "lab", 34),
    "RAD": Room("Imaging laboratory", "lab", 34),
    "PTL": Room("Physiotherapy laboratory", "lab", 34),
    "CL1": Room("Computer laboratory", "lab", 46),
    "LIB": Room("Library", "library", 80),
    "GR1": Room("Sports ground", "sports", 100),
    "GR2": Room("Badminton and throwball courts", "sports", 60),
    "IND": Room("Yoga and indoor games hall", "sports", 60),
    "HALL": Room("Auditorium", "hall", 400),
}
_PLACE = (11.7000, 78.1100)
#: Real places and roughly where they are; the college itself stands nowhere.
_WAYS = (
    ("Attur", ("Attur", 11.600, 78.600), ("Vazhapadi", 11.660, 78.400), ("Ayothiapattinam", 11.670, 78.240)),
    ("Mettur", ("Mettur", 11.790, 77.800), ("Tharamangalam", 11.690, 77.970), ("Omalur", 11.740, 78.040)),
    ("Rasipuram", ("Rasipuram", 11.460, 78.180), ("Mallur", 11.550, 78.140), ("Salem Junction", 11.670, 78.110)),
    ("Sankari", ("Sankari", 11.470, 77.870), ("Magudanchavadi", 11.560, 77.970), ("Kondalampatti", 11.630, 78.130)),
)  # fmt: skip

COMPANIES = (
    Company("Karunai Hospitals", "Hospital", ("BSN",), ("Staff nurse",), (240, 320), 0.5, 50),
    Company("Mullai Children's Hospital", "Hospital", ("BSN", "BPT"), ("Paediatric nurse",
        "Therapist"), (230, 300), 0.3, 58),
    Company("Nalam Diagnostics", "Diagnostics", ("BML", "BRD"), ("Laboratory technician",
        "Imaging technician"), (200, 270), 0.5, 50),
    Company("Udhavi Home Care", "Home care", ("BSN", "BPT"), ("Home care nurse",
        "Home therapist"), (200, 260), 0.35, 50),
    Company("Sigaram Rehabilitation Centre", "Rehabilitation", ("BPT",), ("Physiotherapist",), (220, 290), 0.5, 55),
    Company("Kovai Heart Institute", "Hospital", ("BSN", "BRD"), ("Critical care nurse", "Cath lab "
    "assistant"), (280, 380), 0.16, 68),
    Company("Uyir Blood Centre", "Blood bank", ("BML",), ("Blood bank technician",), (200, 250), 0.4, 50),
    Company("Ilaignar Staffing", "Services", (), ("Trainee",), (150, 180), 0.1, 50),
)  # fmt: skip
_WARD = (("Handover, bed making and vital signs with a mentor.", "Washing hands at the five moments."),
         ("Prepared trays and helped at dressings.", "Order of the tray saves steps."),
         ("Followed the medicine round.", "Five rights before each medicine."),
         ("Wrote the care plan with the mentor.", "Clear words help the next shift."))  # fmt: skip
_BENCH = (("Learnt the way of a sample from desk to result.", "Two checks of the label."),
          ("Ran controls in the morning.", "No result before the control is right."),
          ("Helped at the machines.", "What to do when a value looks odd."),
          ("Wrote the list of the day.", "Units belong to each number."))  # fmt: skip
_HOSPITALS = ("Karunai Hospitals", "District hospital", "Mullai Children's Hospital", "Primary health centre")
INTERNS = Interns(
    stays=(
        Stay(("BSN2", "BSN3", "BSN4", "BPT3", "BPT4", "BML3", "BRD3"), "industrial_training", 8, 18, 6, begins=8),
        Stay(("BSN2", "BSN3", "BPT3", "BML2", "BRD2"), "industrial_training", 3, 40, 3),
    ),
    hosts={"NUR": _HOSPITALS, "PTH": ("Sigaram Rehabilitation Centre", "District hospital"),
           "ALH": ("Nalam Diagnostics", "District hospital", "Uyir Blood Centre")},
    roles={"NUR": ("Student nurse, medical ward", "Student nurse, surgical ward", "Student nurse, children's ward",
                   "Student nurse, community"),
           "PTH": ("Student therapist",), "ALH": ("Student technician",)},
    weeks={"NUR": _WARD, "PTH": (*_WARD[:1], ("Set up exercises with the therapist.", "Watch the face, not only the "
    "joint."),
                                 ("Measured joint movement.", "Same position, same reading."), _WARD[3]),
                                     "ALH": _BENCH},
    criteria=("Comes on time", "Hygiene and safety", "Kind to patients", "Works in a team", "Writes clear notes"),
)  # fmt: skip
QUESTIONS = {
    "ENG": SCHOOL_QUESTIONS["ENG"],
    "MED": (
        "How many chambers does the human heart have?|four|two|three|five",
        "Which cells carry oxygen in the blood?|red blood cells|white blood cells|platelets|nerve cells",
        "Which vitamin does the skin make in sunlight?|vitamin D|vitamin C|vitamin A|vitamin K",
        "The longest bone of the body is the|femur|humerus|tibia|radius",
    ),
    "NUR": (
        "The first step before touching a patient is|hand hygiene|writing notes|opening the window|calling the family",
        "A usual resting pulse of an adult per minute is|60 to 100|20 to 40|120 to 160|160 to 200",
        "Used needles go into|a puncture-proof box|the paper bin|a plastic bag|the sink",
        "Fluids of a patient are written down in|the intake and output chart|the visitor book|the duty list|the diet "
        "card",
    ),
    "PTH": (
        "Moving a limb away from the middle of the body is called|abduction|adduction|flexion|rotation",
        "A goniometer measures|the angle of a joint|muscle strength|blood pressure|body fat",
        "The knee is mainly a|hinge joint|ball and socket joint|pivot joint|fixed joint",
        "Heat treatment is avoided on skin|without feeling|that is dry|of the back|of adults",
    ),
    "ALH": (
        "Which cover protects from X-rays?|lead apron|cotton gown|plastic apron|paper mask",
        "A sample without a label is|not accepted|tested first|kept for a week|labelled by guess",
        "Haemoglobin is measured in|g/dL|cm|mmHg|lux",
        "Which imaging uses sound waves?|ultrasound|CT|X-ray|mammography",
    ),
}  # fmt: skip

_ROAD = ("Traffic at the bus stop", 2, 4, "Leave the bus on the side of the path, one teacher at each door.")
_CALM = ("Work of the hospital is disturbed", 2, 3, "Small groups, phones off, no photos.")


def _visit(title: str, place: str, level: str, day: int, see: str) -> Trip:
    return Trip(title, place, level, day, "08:30", "16:00", 220,
                (("08:30", "Main gate", "Get on the bus"), ("09:45", place, see), ("13:00", "Canteen", "Lunch"),
                 ("15:45", "Main gate", "Back at the college")), (_ROAD, _CALM), "industrial_visit")  # fmt: skip


THINGS = college_things(
    (("Main block", 46_000_000, 13), ("Laboratory block", 21_000_000, 9), ("Hostels", 38_000_000, 10)),
    ("CL1",),
    (
        Thing("MANIKIN", "Practice manikin", "lab", 125_000, 96, ("SKL", "SK2"), each=6, ages=(7, 3),
              fates=((3, "under_repair"),)),
        Thing("BED", "Hospital bed", "lab", 28_000, 120, ("SKL", "SK2"), each=8, ages=(8, 4)),
        Thing("MICRO", "Microscope", "lab", 24_000, 96, ("MIC", "MLT"), each=15, ages=(6, 3)),
        Thing("ANALYSE", "Blood analyser", "lab", 640_000, 96, ("MLT",), ages=(5,)),
        Thing("PHANTOM", "X-ray phantom", "lab", 310_000, 120, ("RAD",), each=2, ages=(6,)),
        Thing("COUCH", "Treatment couch", "lab", 32_000, 120, ("PTL",), each=8, ages=(7, 3)),
    ),
    len(_WAYS),
)  # fmt: skip

NURSING = replace(
    ENGINEERING,
    key="nursing",
    tenant_id="ten-tn-nursing",
    name="Servarayan Nila College of Nursing and Allied Health Sciences",
    short="hea",
    city="Salem",
    postal_code="636000",
    domain="servarayannila.example.edu",
    programs=COURSES.programs,
    subjects=COURSES.subjects,
    rooms=ROOMS,
    levels=COURSES.levels,
    fees={
        level.code: {"TUI": one.fee - 14_000, "LAB": 8_000, "EXAM": 4_000, "LIBR": 2_000}
        for one in DEGREES
        for level in COURSES.levels
        if level.track == one.code
    },
    buses=Buses(
        lines=tuple(BusLine(name, tuple(stops), _PLACE) for name, *stops in _WAYS),
        seats=40,
        fee=18_000,
        share=0.3,
        programs=frozenset(COURSES.programs),
    ),
    examined=frozenset(COURSES.programs),
    homework=COURSES.homework(),
    questions=COURSES.questions(QUESTIONS),
    jobs=college_jobs(COURSES.faculty(11), COUNTS, (26_000, 48_000)),
    staff_plan=college_staff(("NUR", "MED", "ALH"), ("Physiology", "Nursing"), WORDS),
    house=college_house(WORDS, 0.5, 0.8, THINGS, {"lab": "SKL", "computers": "CL1"}),
    campus=replace(
        sized_campus(COLLEGE_CAMPUS, 0.42),
        clubs=tuple(
            replace(one, size=max(12, one.size // 2))
            for one in COLLEGE_CAMPUS.clubs
            if one.name not in ("Coding club", "Robotics club")
        ),
        trips=(
            _visit("Visit to a blood centre", "Blood centre, Salem", "BML2", 61, "From donor to bag"),
            _visit("Visit to a rehabilitation centre", "Rehabilitation centre near Omalur", "BPT2", 93, "Devices and "
            "exercises"),
            _visit("Visit to a village health centre", "Health centre near Attur", "BSN2", 127, "Vaccination and home "
            "visits"),
        ),
    ),
    colours=("#8A1F5C", "#F2A7D3"),
    without=(MATRIC.without | {"M37"}) - {"M42", "M53", "M67", "M68"},
    college=CollegeLife(
        hostel=Hostel(0.5, 66_000, (("Lily block", "female"), ("Jasmine block", "female"), ("Oak block", "male"))),
        placing=Placing(COMPANIES),
        interns=INTERNS,
        shown="BSN4",
    ),
)  # fmt: skip
