"""The staff of the Matric school (NEX-910): shifts, posts that change hands, courses and texts; a draft."""

from nexus.demo.institutions import Job
from nexus.demo.staff_plan import Course, Handover, Shift, StaffPlan, Vacancy

#: Pay is a placeholder until the Owner has checked it.
JOBS = (
    Job("HEAD", "Principal", "Leadership", 1, teaching=True, role="owner", pay=(72_000, 72_000), shift="teach"),
    Job("VHEAD", "Vice principal", "Leadership", 1, teaching=True, role="admin", pay=(52_000, 52_000), shift="teach"),
    Job("KGT", "Kindergarten teacher", "Kindergarten", 5, teaching=True, pay=(14_000, 18_000), shift="teach"),
    Job("PRT", "Primary teacher", "Primary", 20, teaching=True, pay=(16_000, 23_000), shift="teach"),
    Job(
        "BTT",
        "Graduate teacher",
        "Middle and high school",
        28,
        teaching=True,
        pay=(22_000, 31_000),
        shift="teach",
        experts={"TAM": 5, "ENG": 5, "MAT": 5, "SCI": 5, "SOC": 5, "ICT": 3},
    ),
    Job(
        "PGT",
        "Postgraduate teacher",
        "Higher secondary",
        17,
        teaching=True,
        pay=(28_000, 39_000),
        shift="teach",
        experts={"TAM": 2, "ENG": 2, "MAT": 3, "PHY": 2, "CHE": 2, "BIO": 2, "CSC": 2, "COM": 2},
    ),
    Job("PET", "Physical education teacher", "Sports", 3, teaching=True, pay=(18_000, 22_000), shift="teach"),
    Job("OFFICE", "Office assistant", "Office", 6, role="office", pay=(14_000, 20_000)),
    Job("ACCT", "Accountant", "Accounts", 3, role="accounts", pay=(20_000, 28_000)),
    Job("LAB", "Laboratory assistant", "Laboratories", 3, role="lab", pay=(14_000, 17_000), shift="teach"),
    Job("LIB", "Librarian", "Library", 1, role="library", pay=(18_000, 22_000), shift="teach"),
    Job("DRIVER", "Bus driver", "Transport", 6, role="transport", pay=(17_000, 21_000), shift="bus"),
    Job("ATT", "Bus attendant", "Transport", 6, role="transport", pay=(11_000, 13_000), shift="bus"),
    Job("CARE", "Housekeeping and security", "Campus care", 5, role="gate", pay=(11_000, 13_000), shift="care"),
)
_TEACHERS = ("KGT", "PRT", "BTT", "PGT", "PET")

STAFF_PLAN = StaffPlan(
    shifts={
        "teach": Shift("Teaching staff", "08:45", "16:15", 45),
        "office": Shift("Office", "08:30", "17:00", 60),
        "bus": Shift("Bus staff, morning and evening", "07:00", "17:45", 240),
        "care": Shift("Campus care", "07:30", "16:30", 60),
    },
    handovers=(
        Handover("KGT", 2, 1),
        Handover("PRT", 7, 1, reason="retired"),
        Handover("BTT", 2, 1, expert="SCI"),
        Handover("OFFICE", 4, 1, term=1),
        Handover("CARE", 3, 1, term=2),
        Handover("PRT", 3, 2),
        Handover("PRT", 15, 2),
        Handover("BTT", 3, 2, expert="ENG"),
        Handover("BTT", 4, 2, expert="TAM"),
        Handover("PGT", 1, 2, expert="CHE"),
        Handover("LAB", 2, 2, reason="retired"),
        Handover("CARE", 1, 2, term=1),
    ),
    vacancies=(
        Vacancy(
            "BTT",
            "Graduate teacher, Mathematics",
            "Mathematics for Classes 6 to 10, 28 periods a week. B.Sc. Mathematics with B.Ed.; Tamil and English. "
            "The post is free from the start of the next school year.",
            weeks=5,
            applicants=9,
            nth=4,
            expert="MAT",
        ),
        Vacancy(
            "OFFICE",
            "Office assistant, front desk",
            "Front desk, admissions and certificates. Good Tamil and English, and at home with a computer.",
            weeks=2,
            applicants=6,
        ),
        Vacancy(
            "PGT",
            "Postgraduate teacher, Computer Science",
            "Computer Science for Classes 11 and 12, for one more section next year. M.Sc. or MCA with B.Ed.",
            weeks=0,
        ),
    ),
    courses=(
        Course(
            "Reading in the early classes",
            "Teacher training centre, Madurai",
            "in_person",
            12,
            0,
            60,
            ("KGT", "PRT"),
            0.7,
        ),
        Course(
            "First aid at school",
            "Community health trainers",
            "in_person",
            8,
            0,
            75,
            ("PET", "LAB", "ATT", "DRIVER"),
            1,
            2,
        ),
        Course(
            "Question papers that test understanding",
            "School leaders' circle",
            "in_person",
            6,
            0,
            120,
            ("BTT", "PGT"),
            0.6,
        ),
        Course(
            "Child protection for school staff",
            "Child safety trainers",
            "online",
            4,
            1,
            20,
            (*_TEACHERS, "OFFICE", "CARE", "LIB"),
            0.9,
            2,
        ),
        Course("Safe driving of school buses", "Road safety institute", "in_person", 6, 1, 30, ("DRIVER",), 1, 1),
        Course("Safety in the laboratory", "Science teachers' forum", "blended", 10, 1, 110, ("PGT", "LAB"), 0.6, 2),
        Course(
            "Smart board and digital lessons", "Teacher training centre, Madurai", "blended", 10, 2, 45, _TEACHERS, 0.5
        ),
        Course(
            "Safe driving of school buses, yearly renewal",
            "Road safety institute",
            "in_person",
            3,
            2,
            25,
            ("DRIVER",),
            1,
            1,
        ),
        Course(
            "Helping learners before board exams", "School leaders' circle", "online", 5, 2, 130, ("BTT", "PGT"), 0.4
        ),
    ),
    teacher_goals=(
        "Every learner reads aloud once a week",
        "Give back marked work within five days",
        "One lesson a month in the laboratory or outside",
        "Bring the weakest five learners of the class above the pass mark",
        "Prepare a set of practice papers for the unit tests",
        "Use the smart board in one lesson a week",
        "Talk to every parent of the class once a term",
        "Visit two lessons of a colleague and share one idea",
    ),
    other_goals=(
        "Answer every request on the same day",
        "Learn the new screens of the school software",
        "Keep the monthly checklist complete",
        "Finish the first aid course",
        "Help a new colleague in the first month",
    ),
    focus=(
        "Start of the lesson",
        "Questions to the whole class",
        "Work in groups",
        "Use of the board",
        "Help for slower learners",
    ),
    criteria=("Planning", "Clear explanation", "Learners take part", "Checking what was learnt"),
    observed=(
        (3.5, ("A lively lesson. The questions reached every row. Please share the plan with the others.",)),
        (
            2.75,
            (
                "A good lesson with a clear aim. Give the last bench a turn too.",
                "Well prepared. Leave five minutes for a short check at the end.",
            ),
        ),
        (0, ("The aim was not clear to the class. Let us plan the next lesson together.",)),
    ),
    self_reviews=(
        "Most of my classes improved in the half-yearly exam. I want to use the laboratory more often.",
        "The year went well. I need help with the new software for marks.",
        "I took the course and used two ideas in class. Group work still takes too much time.",
        "I kept my work up to date. A second person at the start of the term would help.",
    ),
    reviews={
        5: ("An example for the whole team. Thank you for a very strong year.",),
        4: (
            "Reliable, well prepared and liked by the learners. Next step: guide a new colleague.",
            "Very good work through the whole year.",
        ),
        3: (
            "Good work. Please hand in marks on time next year.",
            "Goals were met for the most part. We agreed on two for the next year.",
        ),
        2: ("Some goals were missed. We meet once a month and look at it together.",),
    },
)
