"""The nursery of the demo (NEX-901): five groups in Erode, 110 children from three to six, no marks and no exams."""

from dataclasses import replace

from nexus.demo import matric
from nexus.demo.house_plan import Bill, Booking, Extra, Repair, Service, Store, Thing
from nexus.demo.institutions import Buses, Institution, Level, News, Room, Talk
from nexus.demo.like import sized_campus, sized_house, told
from nexus.demo.matric_campus import CAMPUS as SCHOOL_CAMPUS
from nexus.demo.matric_house import HOUSE as SCHOOL_HOUSE
from nexus.demo.matric_staff import JOBS as SCHOOL_JOBS
from nexus.demo.matric_staff import STAFF_PLAN as SCHOOL_STAFF
from nexus.demo.staff_plan import Course, Handover, Vacancy

COUNTS = {"HEAD": 1, "KGT": 6, "OFFICE": 1, "ACCT": 1, "CARE": 3}
PAY = {"HEAD": (38_000, 38_000), "KGT": (14_000, 19_000), "OFFICE": (15_000, 15_000), "ACCT": (17_000, 17_000)}
TITLES = {"HEAD": "Head of the nursery", "KGT": "Nursery teacher", "CARE": "Helper"}
JOBS = tuple(
    replace(
        job,
        title=TITLES.get(job.code, job.title),
        department="Groups" if job.code == "KGT" else job.department,
        count=COUNTS[job.code],
        pay=PAY.get(job.code, job.pay),
    )
    for job in SCHOOL_JOBS
    if job.code in COUNTS
)
#: Who does the work of the jobs that a nursery does not have.
_JOBS = {**dict.fromkeys(("PRT", "BTT", "PGT", "PET", "COUNSEL", "VHEAD"), "KGT"), "LAB": "OFFICE", "LIB": "OFFICE",
         "DRIVER": "CARE", "ATT": "CARE", "CANTEEN": "CARE", "NURSE": "CARE"}  # fmt: skip
_WORDS = {"Vaigai Paper": "Bhavani Paper", "Meenambal Paper": "Manjal Paper",
          "Pandiya Print": "Turmeric City Print", "Koodal Offset": "Cauvery Bridge Offset", 
          "Porunai Sports": "Chennimalai Toys", "Madurai": "Erode"}  # fmt: skip
#: A school of 1,600 against 110 children.
SIZE = 0.07

STAFF_PLAN = replace(
    told(SCHOOL_STAFF, _WORDS, _JOBS),
    shifts={code: shift for code, shift in SCHOOL_STAFF.shifts.items() if code != "bus"},
    handovers=(Handover("KGT", 4, 1), Handover("CARE", 2, 1, term=1), Handover("KGT", 2, 2)),
    vacancies=(
        Vacancy("KGT", "Nursery teacher", "For a group of 22 children from the next year. Montessori or D.El.Ed.; "
                "Tamil and English.", weeks=4, applicants=5, nth=5),
    ),
    courses=(
        Course("Learning by play", "Teacher training centre, Erode", "in_person", 12, 0, 60, ("KGT",), 1),
        Course("First aid for children", "Community health trainers", "in_person", 8, 0, 75, ("KGT", "CARE"), 1, 2),
        Course("Child protection", "Child safety trainers", "online", 4, 1, 20, ("KGT", "OFFICE", "CARE"), 1, 2),
        Course("Songs and stories in two languages", "Early years circle", "in_person", 6, 2, 45, ("KGT",), 0.7),
    ),
    teacher_goals=(
        "Read a picture book to the group each day",
        "Watch and note two children each week",
        "Talk to every parent of the group once a term",
        "Bring one thing from nature into the room each week",
    ),
    self_reviews=(
        "The children settled in quickly this year. I want to use more songs in Tamil.",
        "The year went well. A second person at pickup time would help.",
    ),
)  # fmt: skip

_ROOMS = ("PLAY-A", "LKG-A", "LKG-B", "UKG-A", "UKG-B")
_SMALL_HOUSE = sized_house(told(SCHOOL_HOUSE, _WORDS, _JOBS), SIZE)
HOUSE = replace(
    _SMALL_HOUSE,
    stores={
        "OFFICE": Store("Office and craft store", "OFFICE", ("KGT", "OFFICE")),
        "PRIMARY": Store("Craft cupboard of the groups", "OFFICE", ("KGT",)),
        "CARE": Store("Cleaning and repair store", "CARE", ("CARE",)),
    },
    items=tuple(one for one in _SMALL_HOUSE.items if one.store in ("OFFICE", "CARE") and one.sku != "ST-ANSWER"),
    things=(
        Thing("BLD", "Nursery building", "building", 6_400_000, 600, ("Main block",), ages=(9,)),
        Thing("TABLE", "Low table with six chairs", "furniture", 7_800, 96, _ROOMS, each=4, ages=(6, 4, 2)),
        Thing("SHELF", "Open shelf for toys", "furniture", 6_400, 96, _ROOMS, each=2, ages=(5, 3)),
        Thing("SLIDE", "Slide and climbing frame", "sports", 64_000, 84, ("GR1",), ages=(5,)),
        Thing("SWING", "Swing for small children", "sports", 18_000, 84, ("GR1",), each=2, ages=(5, 2)),
        Thing("PC", "Desktop computer", "it", 38_500, 60, ("Office",), each=2, ages=(4,)),
        Thing("TAB", "Tablet for the diary", "it", 12_400, 48, _ROOMS, ages=(2,)),
        Thing("PRN", "Laser printer", "it", 21_000, 60, ("Office",), ages=(3,)),
        Thing("COT", "Rest mat", "furniture", 900, 48, ("HALL",), each=24, ages=(2,)),
        Thing("WATER", "Drinking water plant", "other", 38_000, 84, ("Main block",), ages=(4,)),
    ),
    extras=(
        Extra(330, "OFFICE", "printing", "Diaries and name cards for the new year", (("Name card", 120, 32),), "5130"),
        Extra(120, "KGT", "furniture", "Reading corner", (("Low shelf", 2, 6_400), ("Floor mat", 6, 780)), "5130"),
        Extra(40, "KGT", "sports", "Balls and hoops for the yard", (("Hoop", 24, 85), ("Soft ball", 20, 120)), "5130"),
        Extra(9, "OFFICE", "computers", "Tablet for the door", (("Tablet, 8 inch", 1, 11_800),), "5130", "offers"),
        Extra(2, "KGT", "furniture", "New rest mats", (("Rest mat", 12, 940),), "5130", "asked"),
    ),
    repairs=(
        Repair("electrical", "normal", "One fan does not turn.", "CLASSES", "Condenser changed."),
        Repair("plumbing", "high", "The low wash basin drips.", "HALL", "Seal changed."),
        Repair("carpentry", "normal", "A chair is loose.", "CLASSES", "Screws changed."),
        Repair("carpentry", "urgent", "A bolt of the slide is loose.", "SLIDE", "Bolt changed, all others checked."),
        Repair("it", "normal", "The tablet does not charge.", "TAB", "Cable changed."),
        Repair("cleaning", "high", "Water on the floor near the door.", "HALL", "Cleaned and dried."),
        Repair("other", "normal", "The water from the plant tastes odd.", "WATER", "Filter changed, water tested."),
    ),
    services=(
        Service("Check swings, slide and sand", 30, "GR1", "CARE", 3),
        Service("Change the filters of the water plant", 60, "WATER", "CARE", -4),
        Service("Check fire extinguishers", 180, "HALL", "CARE", 23),
    ),
    bookings=(
        Booking("Staff meeting", "HALL", 3, "16:20", "17:20", 11, "HEAD", 2),
        Booking("Talk for parents: food for small children", "HALL", 5, "16:30", "17:30", 60, "KGT", 8),
    ),
    bills=(
        Bill("5100", "Electricity", 12, 6_800, 9_600),
        Bill("5120", "Internet and phones", 8, 1_900, 2_100),
        Bill("5140", "Repairs and small works", 24, 2_000, 7_000),
        Bill("5170", "Insurance and permits", 15, 28_000, 31_000, (4,)),
        Bill("5160", "Festivals and annual day", 14, 4_000, 9_000, (8, 10, 1)),
        Bill("5210", "Bank charges", 28, 240, 420),
        Bill("5220", "Fruit and milk for the morning break", 9, 14_000, 17_500),
    ),
    bank=900_000,
    loan=400_000,
    loan_part=8_000,
    menders={"it": "OFFICE", "": "CARE"},
)

_CAMPUS = told(SCHOOL_CAMPUS, {**_WORDS, "School closes": "The nursery closes"}, {**_JOBS, "1": "PLAY"})
CAMPUS = replace(
    sized_campus(_CAMPUS, SIZE),
    hand_over_until=6,
    clubs=(),
    houses=(),
    occasions=tuple(
        replace(one, venue="Activity hall" if one.venue != "School garden" else "Garden", points=(), share=0)
        for one in _CAMPUS.occasions
        if one.title in ("Drawing competition", "Food festival", "Tree planting", "Annual day", 
                         "Open day for new families",                          "Music and dance evening")
    ),
    trips=(replace(_CAMPUS.trips[0], level="UKG"), replace(_CAMPUS.trips[4], level="UKG")),
    drills=tuple(one for one in _CAMPUS.drills if one.kind != "evacuation"),
    complaints=tuple(one for one in _CAMPUS.complaints),
    assembly_points=("Yard", "Front gate"),
)  # fmt: skip

NOTICES = (
    News(1, "Welcome to the nursery", "Doors open at 8:45. Please bring a spare set of clothes and the health form.\n\n"
         "மழலையர் பள்ளிக்கு உங்களை வரவேற்கிறோம்."),
    News(9, "Who may fetch your child", "Please keep the list of people who may fetch your child up to date.",
         "guardian", acknowledge=True),
    News(24, "Name tags", "Please write the name of your child on the bag, the bottle and the lunch box."),
    News(52, "Health check", "A doctor looks at eyes, ears and teeth next Tuesday."),
    News(80, "Watching children at play", "Please finish two notes for each child by Friday.", "teacher"),
    News(103, "Fees of the next term", "The invoice of the next term is in the app.", "guardian"),
    News(128, "Rainy days", "Please pack a raincoat and one more set of clothes.\n\nமழைக்கால உடையை அனுப்பவும்."),
    News(171, "How your child grows", "The notes on the first steps are in the app. Please ask the teacher.",
         "guardian"),
    News(214, "Annual day", "The children sing and dance next month. No costume needs to be bought."),
)  # fmt: skip
TALKS = (
    Talk("Afternoon sleep", ("{child} is tired in the evening. Did {child} sleep today?", "Yes, for half an hour after "
         "lunch.", "Thank you.")),
    Talk("Food", ("{child} brought the lunch box back full.", "There was a birthday today and much fruit. Nothing to "
         "worry about.")),
    Talk("Pickup by the grandmother", ("My mother fetches {child} tomorrow.", "She is on the list. Please ask her "
         "to bring the card.")),
    Talk("மதிய உணவு", ("வணக்கம். {child} இன்று நன்றாகச் சாப்பிட்டதா?", "ஆம், எல்லாவற்றையும் சாப்பிட்டது.", "நன்றி.")),
)  # fmt: skip

#: What the generators call things in a school.
WORDS = {
    "School": "Nursery", "school": "nursery", "Learners": "Children", "learners": "children", "Learner": "Child",
    "learner": "child", "Parents of Class 5": "Parents of the UKG", "class teacher": "group teacher",
    "Classes go on": "The nursery opens again", "Paid the bus fee, but moved close to the school.": "Paid twice.",
    "I would like to talk about the maths marks.": "I would like to talk about the lunch box.",
    "Can we meet in the library?": "Can we meet after four?", "the principal": "the head",
    "Please hand in marks on time next year.": "Please write the diary on time next year.",
    "equipment and buses": "equipment", "Campus cards, canteen, shop and trips": "Trips",
    "Get on the bus": "Get on the van", "bus stop": "van stop", "all classes left": "all groups left",
    "All classes counted": "All groups counted", "classes": "groups", "Classes": "Groups",
    "Drivers were called; buses are at the gate at 13:45.": "All parents were called.", "The bus": "The door",
    "Leave the bus": "Leave the van", "Needs the bus": "Needs the van",
    "Food in the canteen": "Food in the morning break", "library books": "picture books",
    "Please send the exam dates earlier.": "Please send the holiday list earlier.",
    "exam duties": "door duties", "homework": "songs", "Homework": "Songs", "Buses": "Garden",
}  # fmt: skip

NURSERY = Institution(
    key="nursery",
    tenant_id="ten-tn-nursery",
    name="Manjal Mottu Nursery",
    short="nur",
    type="ey",
    city="Erode",
    postal_code="638000",
    domain="manjalmottu.example.edu",
    programs={"KG": ("Nursery", "early_years")},
    subjects={code: one for code, one in matric.SUBJECTS.items() if code in {x.subject for x in matric.KINDERGARTEN}},
    weeks={"kindergarten": matric.WEEKS["kindergarten"]},
    rooms={"HALL": Room("Activity hall", "hall", 120), "GR1": Room("Yard with sand and slide", "sports", 60)},
    levels=tuple(
        Level("KG", code, name, n, sections, 22, 2 + n, "KGT", {"": matric.KINDERGARTEN}, week="kindergarten",
              one_teacher=True)
        for n, (code, name, sections) in enumerate(
            (("PLAY", "Play group", ("A",)), ("LKG", "LKG", ("A", "B")), ("UKG", "UKG", ("A", "B"))), 1)
    ),
    fee_heads={code: name for code, name in matric.FEE_HEADS.items() if code in ("TUI", "TERM", "BOOK")},
    fees={code: {"TUI": tuition, "TERM": 2_500, "BOOK": 1_500}
          for code, tuition in (("PLAY", 24_000), ("LKG", 27_000), ("UKG", 28_000))},
    buses=Buses((), 0, 0, 0, frozenset()),
    examined=frozenset(),
    exams=(),
    bands=(),
    notices=NOTICES,
    talks=TALKS,
    homework={},
    answers=(),
    questions={},
    comments=(),
    jobs=JOBS,
    staff_plan=STAFF_PLAN,
    house=HOUSE,
    campus=CAMPUS,
    without=matric.MATRIC.without | {
        "M20", "M21", "M22", "M30", "M31", "M32", "M33", "M35", "M36", "M38", "M39", "M45", "M46", "M51", "M52", "M54",
        "M55", "M56",
        "M62", "M65", "M70", "M72", "M80", "M81", "M87", "M88", "M89", "M90",
    },
    colours=("#8A4A0B", "#F4C08A"),
    words=WORDS,
    siblings=0.1,
)  # fmt: skip
