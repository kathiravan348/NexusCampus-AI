"""Staff and things of the colleges (NEX-902), a draft: the plan of the school where it fits, the rest its own."""

from collections.abc import Mapping
from dataclasses import replace

from nexus.demo.college_campus import FACULTY
from nexus.demo.house_plan import Booking, HousePlan, Repair, Service, Store, Thing
from nexus.demo.institutions import Job
from nexus.demo.like import sized_house, told
from nexus.demo.matric_house import HOUSE as SCHOOL_HOUSE
from nexus.demo.matric_staff import JOBS as SCHOOL_JOBS
from nexus.demo.matric_staff import STAFF_PLAN as SCHOOL_STAFF
from nexus.demo.staff_plan import Course, Handover, Shift, StaffPlan, Vacancy

_TITLES = {"VHEAD": "Dean, academics", "PET": "Director of physical education", "LAB": "Laboratory instructor",
           "NURSE": "Nurse", "OFFICE": "Office assistant"}  # fmt: skip

#: What the plan of the school calls things → what a college calls them.
HOUSE_WORDS = {
    "Set of textbooks": "Book bank set", "Textbooks for the new year": "Books for the book bank",
    "Learner diary": "Student handbook", "Diaries": "Handbooks", "board practicals": "semester practicals",
    "Annual day and sports day": "Festival, symposium and sports day", "annual day": "cultural festival",
    "Board exam fees, Classes 10 and 12": "University exam fees", "language lessons": "language laboratory",
    "Goods for the school shop": "Goods for the college shop", "School bus": "College bus",
}  # fmt: skip


def college_jobs(
    faculty: Mapping[str, int], counts: Mapping[str, int], pay: tuple[int, int], second: Mapping[str, int] | None = None
) -> tuple[Job, ...]:
    """`faculty`: department → teachers; `counts`: job → people, 0 leaves it out; `second`: teachers of shift II."""
    low, high = pay
    kept = [job for job in SCHOOL_JOBS if job.code not in FACULTY and counts.get(job.code, job.count)]
    others = [
        replace(
            job,
            title=_TITLES.get(job.code, job.title),
            count=counts.get(job.code, job.count),
            pay=(round(job.pay[0] * 16 / 1000) * 100, round(job.pay[1] * 16 / 1000) * 100) if job.teaching else job.pay,
        )
        for job in kept
    ]
    posts = [
        replace(job, count=counts[job.code])
        for job in (
            Job("WARDEN", "Hostel warden", "Hostel", 0, role="warden", pay=(24_000, 34_000)),
            Job("PLACE", "Placement officer", "Placement", 0, role="placement", pay=(28_000, 42_000)),
        )
        if counts.get(job.code)
    ]
    if second:
        posts.append(Job("FAC2", "Assistant professor, shift II", "Shift II", sum(second.values()), teaching=True,
                         experts=dict(second), pay=(low * 9 // 10, high * 8 // 10), shift="late"))  # fmt: skip
    return (
        *others[:2],
        Job("HOD", "Professor and head of department", "Departments", counts["HOD"], teaching=True,
            pay=(high * 12 // 10, high * 15 // 10), shift="teach"),
        Job("FAC", "Assistant professor", "Departments", sum(faculty.values()), teaching=True, experts=dict(faculty),
            pay=(low, high), shift="teach"),
        *others[2:],
        *posts,
    )  # fmt: skip


def college_staff(experts: tuple[str, str, str], subjects: tuple[str, str], words: Mapping[str, str]) -> StaffPlan:
    """`experts`: departments with posts that change hands or are free; `subjects`: names of the last two."""
    one, two, three = experts
    everyone = ("FAC", "HOD", "PET")
    return replace(
        told(SCHOOL_STAFF, words, FACULTY),
        shifts={**SCHOOL_STAFF.shifts, "late": Shift("Shift II", "13:15", "18:15", 15)},
        handovers=(
            Handover("FAC", 1, 1, expert=one),
            Handover("FAC", 1, 1, expert=two, reason="retired"),
            Handover("OFFICE", 2, 1, term=1),
            Handover("CARE", 2, 1, term=2),
            Handover("FAC", 0, 2, expert=three),
            Handover("FAC", 2, 2, expert=one),
            Handover("CARE", 1, 2, term=1),
        ),
        vacancies=(
            Vacancy("FAC", f"Assistant professor, {subjects[0]}", "Lectures and laboratories, 14 hours a week. "
                    "Master's degree with first class and NET, SET or Ph.D.", weeks=5, applicants=14, nth=1,
                    expert=two),
            Vacancy("OFFICE", "Office assistant, exam office", "Hall tickets, mark sheets and requests of students. "
                    "Good Tamil and English.", weeks=2, applicants=9),
            Vacancy("FAC", f"Assistant professor, {subjects[1]}", "For one more section next year.", weeks=0),
        ),
        courses=(
            Course("Outcome-based teaching", "Faculty training centre", "in_person", 30, 0, 60, everyone, 0.5),
            Course("First aid on the campus", "Community health trainers", "in_person", 8, 0, 75, ("PET",
                "LAB", "CARE"), 1, 2),
            Course("Question papers that test understanding", "Exam reform circle", "in_person", 6, 0, 120, (
                "FAC",), 0.4),
            Course("Equal treatment and prevention of ragging", "Safe campus trainers", "online", 4, 1, 20,
                   (*everyone, "OFFICE", "CARE", "LIB"), 0.9, 2),
            Course("Safety in the laboratory", "Science teachers' forum", "blended", 10, 1, 110, ("FAC",
                "LAB"), 0.4, 2),
            Course("Writing papers and project proposals", "Research methods circle", "blended", 18, 2, 45, (
                "FAC",), 0.3),
            Course("Guiding student projects", "Faculty training centre", "online", 6, 2, 100, ("FAC", "HOD"), 0.35),
        ),
        teacher_goals=(
            "Every student hands in the record on time",
            "Give back marked tests within a week",
            "Publish one paper with students",
            "Bring the arrears of the class below five",
            "Guide two final-year projects to a working model",
            "Invite one guest from practice each semester",
            "Visit two lectures of a colleague and share one idea",
        ),
        self_reviews=(
            "Results of my subjects went up. I want to bring more practice into the lectures.",
            "The year went well. I need help with the new software for marks.",
            "I guided three projects. Research had too little time.",
            "I kept my work up to date. A second person in the exam weeks would help.",
        ),
    )  # fmt: skip


def college_house(
    words: Mapping[str, str], times: float, money: float, things: tuple[Thing, ...], rooms: Mapping[str, str]
) -> HousePlan:
    """`rooms`: what the plan needs a room for (`lab`, `computers`) → its code."""
    lab, computers = rooms["lab"], rooms["computers"]
    house = sized_house(told(SCHOOL_HOUSE, words, FACULTY), times, money=money)
    return replace(
        house,
        stores={**{code: one for code, one in house.stores.items() if code != "PRIMARY"},
                "PRIMARY": Store("Store of the first-year block", "OFFICE", ("FAC", "OFFICE"))},
        things=things,
        extras=tuple(one for one in house.extras if "play corner" not in one.purpose and "fume" not in one.purpose),
        repairs=(
            *(one for one in house.repairs if one.place not in ("CHL", "BOARD", "BUS")),
            Repair("it", "normal", "The projector shows a red tint.", "PROJ", "Lamp changed."),
            Repair("other", "high", "A machine in the laboratory makes a loud noise.", lab, "Bearing changed and "
            "tested."),
        ),
        services=(
            Service("Generator service", 180, "GEN", "CARE", 41),
            Service("Change the filters of the water plant", 60, "WATER", "CARE", -4),
            Service("Check fire extinguishers", 180, "HALL", "CARE", 23),
            Service("Check the machines of the laboratory", 90, lab, "LAB", 12),
            Service("Clean the computer laboratory, fans and cables", 60, computers, "LAB", 9),
            Service("Check the ground and the poles", 30, "GR1", "PET", 3),
        ),
        bookings=(
            Booking("Guest lecture", "HALL", 3, "16:15", "17:15", 180, "FAC", 1),
            Booking("Meeting of the heads of department", "HALL", 2, "16:15", "17:15", 14, "VHEAD", 2),
            Booking("Practice for the cultural festival", "HALL", 4, "16:15", "17:45", 70, "FAC", 3),
            Booking("Coding club", computers, 5, "16:15", "17:30", 40, "FAC", 1),
            Booking("Mock interviews", "LIB", 1, "16:15", "17:30", 24, "HOD", 2),
            Booking("Table tennis, practice for the zonal games", "IND", 5, "16:20", "17:30", 16, "PET", 1),
        ),
    )  # fmt: skip


def college_things(
    buildings: tuple[tuple[str, int, int], ...], computers: tuple[str, ...], own: tuple[Thing, ...], buses: int
) -> tuple[Thing, ...]:
    """`buildings`: name, rupees and age."""
    return (
        *(Thing(f"BLD{n}", name, "building", cost, 600, (name,), ages=(age,))
          for n, (name, cost, age) in enumerate(buildings, 1)),
        *((Thing("BUS", "College bus, 54 seats", "vehicle", 2_600_000, 120, ("Bus shed",), each=buses,
                 ages=(8, 6, 5, 3)),) if buses else ()),
        Thing("DESK", "Set of desks and benches", "furniture", 68_000, 120, ("CLASSES",), ages=(9, 7, 6, 5),
              trade="furniture", new=(250, 4), fates=((7, "disposed"), (12, "under_repair"))),
        Thing("PROJ", "Projector", "it", 52_000, 72, ("CLASSES",), ages=(3, 4, 5), trade="computers", new=(410, 6),
              fates=((5, "under_repair"),)),
        Thing("PC", "Desktop computer", "it", 42_000, 60, computers, each=42, ages=(5, 4, 3, 2), trade="computers",
              new=(190, 20), fates=((3, "disposed"), (8, "disposed"), (14, "under_repair"), (21, "lost"))),
        Thing("SRV", "Server", "it", 385_000, 72, (computers[0],), each=2, ages=(4, 2)),
        Thing("PRN", "Laser printer", "it", 27_000, 60, ("Office", "Exam office", "Staff room", "LIB"), ages=(4, 2)),
        Thing("CAM", "Camera at the gate and in the yard", "it", 8_600, 60, ("Main gate", "Back gate", "Yard"), each=4,
              ages=(3,)),
        *own,
        Thing("RACK", "Book rack", "furniture", 9_400, 120, ("LIB",), each=30, ages=(10, 8, 3)),
        Thing("TABT", "Table tennis table", "sports", 24_000, 96, ("IND",), each=4, ages=(6, 3), fates=((1, "lost"),)),
        Thing("SOUND", "Sound system", "other", 285_000, 96, ("HALL",), ages=(5,)),
        Thing("GEN", "Generator, 125 kVA", "other", 1_150_000, 120, ("Power room",), ages=(7,)),
        Thing("WATER", "Drinking water plant", "other", 165_000, 84, ("Main block", "Canteen", "Library"), ages=(5, 4)),
    )  # fmt: skip
