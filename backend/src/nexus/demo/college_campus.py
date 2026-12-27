"""Life on the campus of the colleges (NEX-902), a draft: prices, texts and events are invented."""

from dataclasses import replace

from nexus.demo.campus_plan import Caller, CampusPlan, Club, Drill, Occasion, Product, Team
from nexus.demo.like import told
from nexus.demo.matric_campus import CAMPUS as SCHOOL_CAMPUS

_ALL, _GUESTS = ("learners", "staff"), ("learners", "staff", "guardians")
FACULTY = {"KGT": "FAC", "PRT": "FAC", "BTT": "FAC", "PGT": "FAC"}
_FIRE_LOG = (
    ("action", "The siren rang and everybody left the building."),
    ("update", "All departments counted at the assembly points."),
    ("decision", "Everybody may go back. The laboratories shut the gas first next time."),
)
_FIRE = "Fire drill on the campus today. Everybody is well and back at work. Nothing for you to do."
_KABADDI = ("Raider", "Defender", "All-rounder")

CAMPUS: CampusPlan = replace(
    told(SCHOOL_CAMPUS, {"class teacher": "tutor", "bring lunch": "bring papers", "see the school": "see the campus",
                         "teaching post": "faculty post"}, FACULTY),
    forms=(
        "{}: an introduction", "Fundamentals of {}", "{}: theory and practice", "Solved problems: {}", "Advanced {}",
        "{}: a laboratory manual", "{} for the first year", "{}: a handbook", "Case studies: {}", "Lectures on {}",
        "{}: questions and answers", "Modern {}",
    ),
    topics=(
        ("Linear algebra", "512.5"), ("Calculus", "515"), ("Statistics", "519.5"), ("Modern physics", "539"),
        ("Physical chemistry", "541"), ("Computer networks", "004.6"), ("Algorithms", "005.1"), ("Databases", "005.74"),
        ("Operating systems", "005.43"), ("Machine learning", "006.31"), ("Digital electronics", "621.381"),
        ("Signals and systems", "621.382"), ("Electrical machines", "621.31"), ("Thermodynamics", "621.402"),
        ("Machine design", "621.815"), ("Surveying", "526.9"), ("Concrete structures", "624.183"),
        ("Hydraulics", "627"), ("Materials", "620.11"), ("Renewable energy", "333.794"), ("Accounting", "657"),
        ("Management", "658"), ("Economics", "330"), ("Marketing", "658.8"), ("English prose", "828"),
        ("Tamil poetry", "894.811"), ("Indian constitution", "342.54"), ("Environmental studies", "363.7"),
        ("Interview skills", "650.144"), ("Aptitude tests", "153.93"),
    ),
    borrow_from=17,
    products=(
        Product("Notebook, 200 pages", "stationery", (("Ruled", "NB-200R", 60), ("Plain", "NB-200P", 60))),
        Product("Record notebook", "stationery", (("One size", "REC", 85),)),
        Product("Observation notebook", "stationery", (("One size", "OBS", 45),)),
        Product("Scientific calculator", "kit", (("One size", "CALC", 1_150),)),
        Product("Drawing kit", "kit", (("Mini drafter and sheets", "DRAW", 780),)),
        Product("Laboratory coat", "kit", (("Medium", "COAT-M", 420), ("Large", "COAT-L", 440))),
        Product("College T-shirt", "uniform", (("Medium", "TEE-M", 350), ("Large", "TEE-L", 350),
                                                ("Extra large", "TEE-X", 370))),
        Product("Safety shoes", "kit", (("Size 7", "SHOE-7", 890), ("Size 8", "SHOE-8", 890), ("Size 9",
            "SHOE-9", 910))),
        Product("Pens, pack of 5", "stationery", (("Blue", "PEN-B", 50), ("Black", "PEN-K", 50))),
        Product("USB stick, 64 GB", "kit", (("One size", "USB", 480),)),
        Product("Strap for the identity card", "kit", (("One size", "STRAP", 40),)),
        Product("Question bank", "books", (("First year", "QB-1", 180), ("Second year", "QB-2", 180))),
    ),
    callers=(
        Caller("guardian_visit", ("To meet the tutor", "To bring papers", "To ask about fees"), share=6),
        Caller("guest", ("To ask about admission", "To see the campus", "Guest lecture"), share=6),
        Caller("delivery", ("Books and paper", "Goods for the laboratory"), ("City parcels",), share=5),
        Caller("contractor", ("Service of the lift", "Service of the generator", "Electrical work"),
               ("Meena Electricals", "Clear Water Services"), share=3, host="CARE"),
        Caller("official", ("Fire safety check", "Visit of the inspection team"), ("District office",), host="HEAD"),
        Caller("interviewee", ("Interview for a faculty post",), host="HEAD"),
    ),
    hand_over_until=0,
    accidents=(
        ("Football ground", "Fell during the match and grazed the knee.", "minor"),
        ("Staircase of the main block", "Slipped on the last step.", "minor"),
        ("Laboratory", "Small burn on the finger. Cooled under running water.", "minor"),
        ("Basketball court", "Twisted the ankle. Cold pack for 20 minutes.", "needs_treatment"),
        ("Corridor", "Two students bumped into each other.", "none"),
    ),
    praise=(
        ("Helping others", "Ran a revision hour for the first year."),
        ("Project", "Showed the working model at the symposium."),
        ("Laboratory work", "Left the bench clean and wrote exact readings."),
        ("Teamwork", "Held the project group together before the review."),
        ("Honesty", "Brought a lost phone to the office."),
        ("Service", "Gave blood at the camp and helped at the desk."),
    ),
    warnings=(
        ("Late to class", "Came late to the first hour three times this week."),
        ("Record not handed in", "Laboratory record missing for the second time."),
        ("Phone in class", "Used a phone during the lecture."),
        ("Identity card", "Came without the identity card again."),
        ("Attendance", "Attendance is close to 75 %."),
    ),
    incidents=(
        ("Canteen", "low", "A quarrel over the queue.", "Both said sorry. The tutor spoke with them."),
        ("Car park", "low", "Two-wheeler without a helmet.", "Warned; the keys were given back after the talk."),
        ("Hostel gate", "medium", "Came back after the closing time without a pass.", "The family was told."),
        ("Corridor", "medium", "A glass pane was broken with a ball.", "The group pays for the glass."),
        ("Main block", "medium", "Second-year students made a new student sing.",
         "The committee against ragging heard both sides and warned them in writing."),
    ),
    talks=(
        "Worried about the coming exams. We made a study plan with breaks.",
        "The plan works well. Sleeps better.",
        "Misses home. Joins the music club next week.",
        "Three arrears and little hope. We chose the one to clear first.",
        "Doing well. No more talks planned; the door stays open.",
    ),
    cases=(
        ("emotional", "early_help", (
            ("concern", "Has stopped coming to class since the holidays."),
            ("meeting", "First talk with the counsellor and the tutor."),
            ("action", "A talk every two weeks."),
        )),
        ("online", "concern", (
            ("concern", "Received unkind messages in a chat group."),
            ("action", "The student left the group. Those involved were heard by the committee."),
            ("outcome", "No new messages for six weeks."),
        )),
        ("neglect", "early_help", (
            ("concern", "Skips meals because money is short."),
            ("meeting", "Talk with the student about aid. The father has lost his job."),
            ("action", "Meals at no cost until the end of the term."),
            ("outcome", "Aid was granted. Closed with everyone's agreement."),
        )),
        ("other", "concern", (
            ("concern", "Works at night and sleeps in the first hour."),
            ("meeting", "Agreed on two evenings a week."),
            ("action", "The tutor looks at it again in a month."),
        )),
    ),
    houses=(),
    clubs=(
        Club("Coding club", "Technical", "Friday, 16:15", 60, "FAC", 17),
        Club("Robotics club", "Technical", "Tuesday, 16:15", 36, "FAC", 17),
        Club("Tamil literary circle", "Language", "Wednesday, 16:15", 48, "FAC", 17),
        Club("Music and dance", "Arts", "Monday, 16:15", 55, "FAC", 17),
        Club("National service group", "Service", "Saturday, 09:30", 100, "FAC", 17),
        Club("Eco club", "Service", "Thursday, 16:15", 45, "FAC", 17),
        Club("Entrepreneurs' circle", "Academic", "Wednesday, 16:15", 40, "FAC", 18),
        Club("Photography club", "Arts", "Thursday, 16:15", 32, "FAC", 17),
        Club("Fitness group", "Sports", "Monday, 16:15", 50, "PET", 17),
    ),
    occasions=(
        Occasion(3, "Welcome of the first year", "academic", "Auditorium", "10:00", "12:30", _GUESTS, 0.1),
        Occasion(38, "Blood donation camp", "community", "Seminar hall", "09:30", "15:00", _ALL, 0.05),
        Occasion(62, "Guest lecture: from college to a first job", "academic", "Seminar hall", "14:00",
            "16:00", _ALL, 0.07),
        Occasion(84, "Hackathon, 24 hours", "academic", "Computer centre", "09:00", "18:00", _ALL, 0.04),
        Occasion(98, "Technical symposium", "academic", "Auditorium", "09:30", "16:30", ("learners", "staff",
            "public"), 0.15),
        Occasion(120, "Sports day", "sports", "Sports ground", "08:30", "16:30", _ALL, 0.12),
        Occasion(134, "Harvest festival", "community", "College ground", "10:00", "15:00", _ALL, 0.2),
        Occasion(150, "Open day for new students", "open_day", "Main block", "10:00", "14:00", ("guardians", "public")),
        Occasion(168, "Cultural festival", "cultural", "Open-air stage", "10:00", "20:00", _ALL, 0.22),
        Occasion(182, "Project exhibition", "academic", "Main block", "10:00", "16:00", ("learners", "staff",
            "public"), 0.08),
        Occasion(192, "College day", "cultural", "Auditorium", "16:00", "20:00", _GUESTS, 0.15),
        Occasion(203, "Farewell for the final year", "other", "Auditorium", "14:00", "17:00", _ALL),
    ),
    teams=(
        Team("Cricket", "Cricket, men", "Open", "boys", (17, 24), 16, "run", 130, 230, ("Batter", "Bowler",
            "All-rounder"), (2, 4)),
        Team("Kabaddi", "Kabaddi, men", "Open", "boys", (17, 24), 12, "point", 30, 48, _KABADDI, (1, 3)),
        Team("Volleyball", "Volleyball, women", "Open", "girls", (17, 24), 12, "point", 50, 75, ("Setter",
            "Hitter"), (2, 5)),
        Team("Football", "Football, men", "Open", "boys", (17, 24), 18, "goal", 1, 5, ("Forward", "Back",
            "Keeper"), (3, 5)),
        Team("Badminton", "Badminton", "Open", "mixed", (17, 24), 10, "point", 32, 63, ("Singles", "Doubles"), (1, 5)),
    ),
    rivals=("Karuvelam College", "Pasumai Hills College", "Vellaru Institute", "Sengodi College", "Thenmalai College"),
    fitness=(("100 m run", "seconds", 14.6, 1.2), ("Standing long jump", "cm", 196, 24), ("Push-ups in a "
    "minute", "count", 24, 7)),
    fitness_ages=(17, 17),
    trips=(),
    drills=(
        Drill(24, "fire", "Fire drill, first semester", _FIRE, _FIRE_LOG),
        Drill(92, "evacuation", "Evacuation drill of the laboratories", _FIRE, _FIRE_LOG),
        Drill(118, "weather", "Heavy rain, college closes early",
              "Heavy rain is expected. The college closes at 14:00 today. Buses leave at 14:10. Students of the hostel "
              "stay in.\n\nகனமழை காரணமாகக் கல்லூரி இன்று மதியம் 2:00 மணிக்கு மூடப்படும்.",
              (("decision", "The college closes at 14:00."), ("action", "Buses are at the gate at 13:45."),
               ("update", "The last bus left at 14:25.")), "real", False),
        Drill(170, "fire", "Fire drill, second semester", _FIRE, _FIRE_LOG),
    ),
    assembly_points=("Sports ground, north side", "Sports ground, south side", "Car park"),
)  # fmt: skip
