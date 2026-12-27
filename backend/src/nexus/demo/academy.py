"""The coaching academy of the demo (NEX-906): NEET, JEE and TNPSC in Chennai, 50 batches, 2,000 learners."""

from dataclasses import replace

from nexus.demo import academy_prep, college
from nexus.demo.academy_questions import QUESTIONS
from nexus.demo.academy_words import WORDS as ACADEMY_WORDS
from nexus.demo.college import Courses, Degree
from nexus.demo.college_campus import CAMPUS as COLLEGE_CAMPUS
from nexus.demo.college_plan import HOUSE_WORDS, college_house, college_jobs, college_staff, college_things
from nexus.demo.house_plan import Booking, Service, Thing
from nexus.demo.institutions import Buses, Institution, Room, Task
from nexus.demo.like import sized_campus
from nexus.demo.matric import MATRIC
from nexus.demo.staff_plan import Course, Shift

_NEET = "Physics@PHY; Chemistry@CHE; Botany@BOT; Zoology@ZOO"
_JEE = "Physics@PHY; Chemistry@CHE; Mathematics@MAT"
_STATE = (
    "General Tamil@TAM; History and Culture of Tamil Nadu@HIS; Indian Polity@POL; Geography and Economy@GEO; "
    "Aptitude and Mental Ability@APT"
)
_DAY, _EVENING = "morning", "evening"
DEGREES = (
    Degree("NEW", "NEET, two years beside school", "NEET evening", 8, "PHY", (_NEET, _NEET), 65_000, age=16,
           kind="batch_program", week=_EVENING),
    Degree("NER", "NEET, one year full day", "NEET repeaters", 8, "BOT", (_NEET,), 110_000, age=18,
           kind="batch_program", week=_DAY, hours=6),
    Degree("JEW", "JEE, two years beside school", "JEE evening", 5, "MAT", (_JEE, _JEE), 70_000, age=16,
           kind="batch_program", week=_EVENING, hours=5),
    Degree("JER", "JEE, one year full day", "JEE repeaters", 3, "CHE", (_JEE,), 115_000, age=18,
           kind="batch_program", week=_DAY, hours=8),
    Degree("TNA", "TNPSC Group 1 and 2", "TNPSC Group 1 and 2", 5, "POL", (_STATE,), 24_000, age=23,
           kind="batch_program", week=_DAY, hours=5),
    Degree("TNB", "TNPSC Group 4", "TNPSC Group 4", 8, "HIS", (_STATE,), 12_000, age=22, kind="batch_program",
           week=_EVENING, hours=3),
)  # fmt: skip
COURSES = Courses(DEGREES, sport="", own={"DOUBT": ("Doubt hour", 1), "PRACT": ("Timed practice", 1)})
COUNTS = {"HOD": 5, "PET": 0, "OFFICE": 11, "ACCT": 4, "LAB": 4, "LIB": 2, "DRIVER": 0, "ATT": 0, "CARE": 12,
          "NURSE": 0, "COUNSEL": 3, "CANTEEN": 0}  # fmt: skip
WORDS = {
    "Vaigai Paper": "Marina Paper", "Meenambal Paper": "Adyar Paper", "Pandiya Print": "Coovum Print",
    "Koodal Offset": "Mount Road Offset", "Porunai Sports": "Beach Road Sports", "Madurai": "Chennai",
    **HOUSE_WORDS, "Festival, symposium and sports day": "Talks and award day",
    "University exam fees": "Printing of mock tests", "College bus": "Van", "Goods for the college shop":
        "Study material",
}  # fmt: skip
ROOMS = {
    "CL1": Room("Computer test centre 1", "lab", 60),
    "CL2": Room("Computer test centre 2", "lab", 60),
    "LIB": Room("Reading room", "library", 150),
    "DESK": Room("Doubt desk", "other", 40),
    "HALL": Room("Lecture hall", "hall", 350),
}
SHARED = {"PET": "OFFICE", "NURSE": "OFFICE", "CANTEEN": "OFFICE"}

_things = college_things(
    (("Academy building", 58_000_000, 11),),
    ("CL1", "CL2"),
    (Thing("BOARDT", "Touch board", "it", 135_000, 72, ("CLASSES",), ages=(3, 2)),
     Thing("READ", "Reading desk with lamp", "furniture", 7_200, 96, ("LIB",), each=140, ages=(5, 2))),
    0,
)  # fmt: skip
_house = college_house(WORDS, 0.7, 1.4, _things, {"lab": "CL2", "computers": "CL1"})
_kept = {code: one for code, one in _house.stores.items() if code not in ("SPORT", "LAB")}
HOUSE = replace(
    _house,
    stores=_kept,
    items=tuple(one for one in _house.items if one.store in _kept),
    things=tuple(one for one in _house.things if one.code != "TABT"),
    extras=tuple(one for one in _house.extras if one.job not in ("PET", "LAB")),
    repairs=tuple(one for one in _house.repairs if one.place not in ("GR1", "GR2", "IND", "TABT")),
    bills=tuple(one for one in _house.bills if one.account not in ("5110", "5220", "5240")),
    services=(
        *(one for one in _house.services if one.job not in ("PET",)),
        Service("Check the network of the test centres before a mock", 21, "CL2", "LAB", 5),
    ),
    bookings=(
        Booking("Talk: the last 90 days", "HALL", 6, "14:00", "15:30", 300, "FAC", 4),
        Booking("Meeting of the subject heads", "HALL", 2, "14:00", "15:00", 12, "VHEAD", 2),
        Booking("Parents' meeting, NEET", "HALL", 6, "16:00", "17:00", 180, "HOD", 6),
        Booking("Mock on the computer, first group", "CL1", 6, "14:00", "15:15", 58, "FAC", 3),
        Booking("Mock on the computer, second group", "CL2", 6, "14:00", "15:15", 58, "FAC", 3),
    ),
)

_staff = college_staff(("PHY", "CHE", "HIS"), ("Chemistry", "Physics"), WORDS)
_FOR = ("FAC", "FAC2", "HOD")
STAFF = replace(
    _staff,
    shifts={**_staff.shifts, "late": Shift("Evening batches", "15:30", "20:45", 15)},
    vacancies=tuple(replace(one, title=one.title.replace("Assistant professor", "Teacher"),
                            text=one.text.replace("Master's degree with first class and NET, SET or Ph.D.",
                                                  "Master's degree; two years of coaching.")
                            .replace("exam office", "front desk")) for one in _staff.vacancies),
    courses=(
        Course("Teaching for entrance exams", "Coaching teachers' circle", "in_person", 12, 0, 60, _FOR, 0.6),
        Course("Writing good single-choice questions", "Question writers' forum", "online", 6, 1, 45, _FOR, 0.5),
        Course("Stress before exams: what to notice", "Student care trainers", "in_person", 5, 1, 90,
               (*_FOR, "COUNSEL"), 0.7),
        Course("First aid", "Community health trainers", "in_person", 8, 0, 75, ("OFFICE", "CARE", "LAB"), 1, 2),
        Course("Equal treatment at work", "Safe campus trainers", "online", 3, 1, 20, (*_FOR, "OFFICE",
            "CARE"), 0.9, 2),
    ),
    teacher_goals=(
        "Answer every doubt within one day",
        "Bring the class average of the mocks up by ten marks",
        "Write 200 checked questions this year",
        "Look at the wrong answers with the batch after each mock",
        "Record ten lessons for those who were away",
    ),
)  # fmt: skip

_occasions = {"Farewell for the final year": "Send-off before the exams", "Guest lecture: from college to a first job":
              "Talk: how I planned my year", "Welcome of the first year": "Welcome of the new batches"}  # fmt: skip
CAMPUS = replace(
    sized_campus(COLLEGE_CAMPUS, 0.5),
    topics=(
        ("Mechanics", "531"), ("Electricity", "537"), ("Optics", "535"), ("Physical chemistry", "541"),
        ("Organic chemistry", "547"), ("Botany", "580"), ("Zoology", "590"), ("Human physiology", "612"),
        ("Calculus", "515"), ("Algebra", "512"), ("Indian polity", "342.54"), ("Indian economy", "330.954"),
        ("History of Tamil Nadu", "954.82"), ("Tamil grammar", "494.811"), ("Geography of India", "915.4"),
        ("Aptitude tests", "153.93"), ("Current affairs", "909.83"),
    ),
    borrow_from=16,
    nurse="OFFICE",
    canteen="OFFICE",
    clubs=(),
    teams=(),
    trips=(),
    occasions=tuple(
        replace(one, title=_occasions[one.title], venue="Lecture hall", share=0)
        for one in COLLEGE_CAMPUS.occasions if one.title in _occasions
    ),
    praise=(
        ("Progress", "Moved up 200 ranks in three mocks."),
        ("Helping others", "Explained the ray diagrams to the batch."),
        ("Honesty", "Told the teacher about a wrong mark in their favour."),
    ),
    warnings=(
        ("Late to class", "Came late three times this week."),
        ("Mock missed", "Did not write the mock and gave no reason."),
        ("Phone in class", "Used a phone during timed practice."),
    ),
    incidents=(
        ("Two-wheeler stand", "low", "Parked in front of the gate.", "Talked to; a place was given."),
        ("Reading room", "low", "A loud quarrel over a seat.", "Both said sorry."),
    ),
    accidents=(
        ("Staircase", "Slipped on the last step.", "minor"),
        ("Reading room", "Felt dizzy after a night without sleep. Rested and went home with the father.", "minor"),
    ),
    assembly_points=("Car park", "Front gate"),
)  # fmt: skip
_TEXTS = (
    "Thirty questions in forty minutes. Mark the ones you guessed.",
    "Write the right way to solve each question you lost in the last mock.",
    "One page of short notes: formulas, terms and one figure.",
    "Twenty questions of the last five years. Note the time for each.",
)
_TOPICS = {
    "PHY": ("Motion and forces", "Work and energy", "Current electricity", "Optics"),
    "CHE": ("Moles and equations", "Atoms and bonding", "Equilibrium", "Organic reactions"),
    "BOT": ("Cell and cell division", "Photosynthesis", "Genetics", "Plants and reproduction"),
    "ZOO": ("Blood and heart", "Kidney and body fluids", "Hormones", "Human health and disease"),
    "MAT": ("Quadratic equations", "Limits and derivatives", "Integrals", "Probability"),
    "TAM": ("இலக்கணம்", "திருக்குறள்", "சிற்றிலக்கியங்கள்", "உரைநடை"),
    "HIS": ("Sangam age", "Cholas and Pandyas", "Freedom movement in Tamil Nadu", "Art and monuments"),
    "POL": ("Fundamental rights", "Parliament and state assembly", "Village and city councils", "Courts"),
    "GEO": ("Rivers and monsoon", "Soils and crops", "Budget and taxes", "Banks and money"),
    "APT": ("Percentages", "Time and work", "Ratio and average", "Number series"),
}

ACADEMY = Institution(
    key="academy",
    tenant_id="ten-tn-academy",
    name="Kalangarai Ilakku Academy",
    short="aca",
    type="tp",
    city="Chennai",
    postal_code="600000",
    domain="kalangarailakku.example.edu",
    programs=COURSES.programs,
    subjects=COURSES.subjects,
    weeks={
        _DAY: college.WEEKS[_DAY],
        _EVENING: college.week(
            "Evening batch", "17:00-18:00 18:00-19:00 | 19:00-19:15 19:15-20:15", 6, name="Lesson"),
    },
    rooms=ROOMS,
    levels=COURSES.levels,
    fee_heads={"TUI": "Course fee", "MAT": "Study material", "TEST": "Mock tests"},
    fees={level.code: {"TUI": one.fee * 4 // 5, "MAT": one.fee // 10, "TEST": one.fee // 10}
          for one in DEGREES for level in COURSES.levels if level.track == one.code},
    buses=Buses((), 0, 0, 0, frozenset()),
    examined=frozenset(COURSES.programs),
    exams=academy_prep.EXAMS,
    bands=academy_prep.BANDS,
    notices=academy_prep.NOTICES,
    talks=academy_prep.TALKS,
    homework={code: tuple(map(Task, _TOPICS[bank], _TEXTS)) for code, bank in COURSES.expert_of.items()},
    answers=academy_prep.ANSWERS,
    questions=COURSES.questions({bank: found[:4] for bank, found in QUESTIONS.items()}),
    comments=college.COMMENTS,
    jobs=college_jobs(
        COURSES.faculty(14, leads=False), COUNTS, (42_000, 88_000), COURSES.faculty(12, college.SECOND, leads=False)),
    staff_plan=STAFF,
    house=HOUSE,
    campus=CAMPUS,
    colours=("#9A2A1B", "#F5B0A5"),
    words=ACADEMY_WORDS,
    one_guardian=0.1,
    siblings=0.05,
    without=(MATRIC.without | {
        "M37", "M52", "M54", "M55", "M56", "M65", "M66", "M72", "M87", "M89",
    }) - {"M40"},
    prep=academy_prep.PREP,
)  # fmt: skip
