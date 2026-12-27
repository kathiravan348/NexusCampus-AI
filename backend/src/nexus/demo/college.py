"""How a college of the demo is told (NEX-902): courses with their subjects year by year, and what all colleges share.

A subject runs through a whole year; the exams of the odd and the even semester stand in it as two exams.
"""

from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from math import ceil

from nexus.demo.institutions import Bell, Exam, Lesson, Level, News, Subject, Talk, Task, Week

#: Hours a week that one member of the faculty teaches, on average.
LOAD = 13.0
THEORY, LAB, PROJECT = 4, 3, 6
#: Teachers of the day, and those of a second shift, who teach there only.
FACULTY, SECOND = "FAC", "FAC2"


@dataclass(frozen=True)
class Degree:
    """A course. Each text of `years` names its subjects: `Name`, with `@CODE` of the department that teaches it when it
    is not the own one, `!ROOM,ROOM` for a laboratory and `*` for a project; `?` marks an elective."""

    code: str
    name: str
    short: str
    #: Classes in each year.
    sections: int
    #: Department of its teachers.
    expert: str
    years: tuple[str, ...]
    fee: int
    size: int = 40
    age: int = 17
    kind: str = "degree"
    #: Section → what its name adds, e.g. the shift.
    notes: Mapping[str, str] = field(default_factory=dict)
    week: str = "college"
    #: Hours a week of a subject.
    hours: int = THEORY

    @property
    def teachers(self) -> str:
        return SECOND if self.week == "evening" else FACULTY


def _bells(times: str, name: str) -> tuple[Bell, ...]:
    """ "9:00-9:50 9:50-10:40 | 10:40-11:00 …": a pair after `|` is a break."""
    found, number, rest = list[Bell](), 0, False
    for one in times.split():
        if one == "|":
            rest = True
            continue
        start, end = one.split("-")
        number += not rest
        found.append(Bell("Break" if rest else f"{name} {number}", start, end, rest))
        rest = False
    return tuple(found)


def week(title: str, times: str, days: int = 5, name: str = "Hour") -> Week:
    bells = _bells(times, name)
    hours = [nth for nth, bell in enumerate(bells) if not bell.is_break]
    return Week(title, bells, tuple(tuple((day, hour) for hour in hours) for day in range(1, days + 1)))


WEEKS = {
    "college": week(
        "College day",
        "09:00-09:50 09:50-10:40 | 10:40-11:00 11:00-11:50 11:50-12:40 | 12:40-13:30 13:30-14:20 14:20-15:10 "
        "15:10-16:00",
    ),
    "morning": week(
        "Shift I",
        "08:30-09:20 09:20-10:10 | 10:10-10:30 10:30-11:20 11:20-12:10 12:10-13:00",
        6,
    ),
    "evening": week(
        "Shift II",
        "13:30-14:20 14:20-15:10 | 15:10-15:25 15:25-16:15 16:15-17:05 17:05-17:55",
        6,
    ),
}


class Courses:
    """All levels, subjects and homework of a list of degrees."""

    def __init__(
        self, degrees: Sequence[Degree], sport: str = "PET", *, own: Mapping[str, tuple[str, int]] | None = None
    ) -> None:
        """`own`: code → name and hours a week of what the class teacher holds instead of library and mentor hour."""
        self.degrees, self.sport = degrees, sport
        self.held = own or {"READ": ("Library hour", 1), "MENTOR": ("Mentor hour", 1)}
        self.subjects: dict[str, Subject] = {code: Subject(name, "activity") for code, (name, _) in self.held.items()}
        if sport:
            self.subjects["PED"] = Subject("Sports and yoga", "activity")
        self.codes: dict[tuple[str, str], str] = {}
        self.expert_of: dict[str, str] = {}
        #: Job and department → hours a week.
        self.hours: Counter[tuple[str, str]] = Counter()
        self.levels = tuple(self._level(one, year) for one in degrees for year in range(1, len(one.years) + 1))
        self.programs = {one.code: (one.name, one.kind) for one in degrees}

    def _subject(self, name: str, expert: str, year: int, kind: str) -> str:
        """The same name in the same department is the same subject, e.g. mathematics of the first year."""
        if (name, expert) not in self.codes:
            number = sum(code.startswith(f"{expert}{year}") for code in self.subjects) + 1
            code = f"{expert}{year}{number:02d}"
            self.codes[name, expert], self.subjects[code] = code, Subject(name, kind)
            self.expert_of[code] = expert
        return self.codes[name, expert]

    def _lessons(self, one: Degree, year: int) -> tuple[Lesson, ...]:
        made = []
        for text in one.years[year - 1].split(";"):
            text, _, rooms = text.strip().partition("!")
            text, _, expert = text.partition("@")
            project, elective = text.endswith("*"), text.endswith("?")
            hours = LAB if rooms else PROJECT if project else one.hours
            kind = "lab" if rooms else "project" if project else "core"
            expert = expert.strip() or one.expert
            code = self._subject(text.strip(" *?"), expert, year, "elective" if elective else kind)
            made.append(
                Lesson(code, hours, "expert", expert, job=one.teachers, rooms=tuple(filter(None, rooms.split(","))))
            )
            self.hours[one.teachers, expert] += hours * one.sections
        extra = [
            Lesson(code, hours, "leader", rooms=("LIB",) if code == "READ" else ())
            for code, (_, hours) in self.held.items()
        ]
        extra += (
            [Lesson("PED", 1, "expert", job=self.sport, rooms=("GR1", "GR2", "IND"))]
            if self.sport and one.teachers == FACULTY
            else []
        )
        self.hours[one.teachers, one.expert] += sum(hours for _, hours in self.held.values()) * one.sections
        return (*made, *extra)

    def _level(self, one: Degree, year: int) -> Level:
        sections = tuple("ABCDEFGHIJKLMNOP"[: one.sections])
        name = f"{one.short}, year {year}" if len(one.years) > 1 else one.short
        return Level(one.code, f"{one.code}{year}", name, year, sections, one.size, one.age + year - 1, one.teachers,
                     {"": self._lessons(one, year)}, track=one.code, week=one.week, notes=one.notes)  # fmt: skip

    def faculty(self, load: float = LOAD, job: str = FACULTY, *, leads: bool = True) -> dict[str, int]:
        """How many teachers each department needs: for all hours and, if `leads`, one for each class of its own."""
        led = Counter[tuple[str, str]]()
        for one in self.degrees:
            led[one.teachers, one.expert] += one.sections * len(one.years)
        return {
            expert: max(2, led[of, expert] + 1 if leads else 0, ceil(hours / load))
            for (of, expert), hours in self.hours.items()
            if of == job
        }

    def homework(self) -> dict[str, tuple[Task, ...]]:
        return {code: tasks(one.name) for code, one in self.subjects.items() if code in self.expert_of}

    def questions(self, by_expert: Mapping[str, tuple[str, ...]]) -> dict[str, tuple[str, ...]]:
        return {code: by_expert[expert] for code, expert in self.expert_of.items() if expert in by_expert}


def tasks(name: str) -> tuple[Task, ...]:
    return (
        Task(f"Basics of {name}", "Solve the five problems of the unit. Write each step and the units."),
        Task("Terms and definitions", f"Explain four terms of {name} in about 80 words each, with one example."),
        Task(
            f"{name} in practice", f"Find a place near you where {name} is used. Describe it on one page with a sketch."
        ),
        Task(
            "Questions of earlier exams", "Answer one question of 13 marks and two of 2 marks from the last semester."
        ),
    )


#: Marks out of a hundred, grade and grade points; below 50 is an arrear. A draft, no university has checked it.
_BANDS = (("O", "Outstanding", 91, 10), ("A+", "Excellent", 81, 9), ("A", "Very good", 71, 8), ("B+", "Good", 61, 7),
          ("B", "Average", 56, 6), ("C", "Satisfactory", 50, 5), ("RA", "Reappear", 0, 0))  # fmt: skip
BANDS = tuple(
    {"code": code, "label": label, "minPercent": low, "maxPercent": high, "gradePoint": point}
    for (code, label, low, point), high in zip(_BANDS, (100, *(band[2] for band in _BANDS)), strict=False)
)
EXAMS = (
    Exam("IA1", "Internal test 1", term=0, week=6, marks=50, weight=10, start="09:30", end="11:00"),
    Exam("IA2", "Internal test 2", term=0, marks=50, weight=10, start="09:30", end="11:00"),
    Exam("ODD", "Odd semester exam", term=1, marks=100, weight=35, start="10:00", end="13:00", official=True),
    Exam("IA3", "Internal test 3", term=2, week=6, marks=50, weight=10, start="09:30", end="11:00"),
    Exam("EVEN", "Even semester exam", term=2, marks=100, weight=35, start="10:00", end="13:00", official=True,
         promotes=True),
)  # fmt: skip

NOTICES = (
    News(1, "Welcome to the new academic year", "Classes begin at 9:00. New students meet their mentor in the "
         "auditorium at 10:00.\n\nபுதிய கல்வியாண்டிற்கு அனைவரையும் வரவேற்கிறோம்."),
    News(6, "No ragging", "Ragging is a crime. Call the committee at any hour; the number is on your ID card.",
         acknowledge=True),
    News(14, "Course plans", "Please hand in the course plan and the question bank of your subjects "
         "by Friday.", "teacher"),
    News(24, "ID card", "From next week the gate opens with the ID card only."),
    News(37, "Library hours", "The library is open until 8:00 in the evening. Four books at a time, for two weeks."),
    News(58, "Internal test 1", "The seating plan is on the board of each department."),
    News(74, "Scholarships", "Forms for the state scholarship close on the last day of the month. Bring the income "
         "certificate."),
    News(88, "Training day for the faculty", "Outcome-based question papers: Saturday at 2:00 in the seminar hall.",
         "teacher"),
    News(103, "Semester fee", "The invoice is in the app. The office is open until 4:00 for any question."),
    News(128, "Heavy rain", "On days of heavy rain, look at the app before you leave home.\n\nகனமழை நாட்களில் "
         "செயலியைப் பார்க்கவும்."),
    News(150, "Symposium", "Papers and projects for the symposium can be handed in until Friday."),
    News(171, "Marks of the internal test", "The marks are in the app. Please talk to your mentor "
         "if you have a question."),
    News(196, "Arrear exams", "Register for the arrear exams in the exam office this week."),
    News(214, "College day", "Names for music, dance and drama go to the cultural secretary."),
    News(262, "Question papers", "Two sets for each subject, please, to the exam office by Friday.", "teacher"),
)  # fmt: skip
TALKS = (
    Talk("Attendance", ("Good evening. The app shows 74 % for {child}. Is there a problem?",
         "Good evening. Two weeks of fever in August. With the certificate it is 81 %.", "Thank you, I will send it.")),
    Talk("Hostel leave", ("{child} comes home on Friday for a family function.",
         "The out-pass is approved. Please ask for the return by Sunday evening.")),
    Talk("Marks of the internal test", ("Mathematics went badly. What can {child} do?",
         "There is a bridge class on Saturday at 10. I have put the name on the list.", "மிக்க நன்றி.")),
    Talk("Fee receipt", ("I need the receipt for the education loan.", "The office sends it today to your e-mail.")),
    Talk("Internship letter", ("Does the internship in summer count for credits?",
         "Yes, two credits, if the logbook is complete.")),
)  # fmt: skip
ANSWERS = (
    "Attached. I was not sure about the last question.",
    "Done. I checked the result with a second method.",
    "Completed. Please tell me if the sketch is clear enough.",
    "I solved four of five. The third one needs the formula of the next unit.",
    "Here is my work. The readings are from the laboratory of Tuesday.",
    "முடித்துவிட்டேன். கடைசிக் கேள்வி மட்டும் புரியவில்லை.",
)
COMMENTS = (
    (9, ("Excellent. Clear steps and a good sketch.", "Very good. Please present it in the next class.")),
    (7, ("Good work. Name the assumptions.", "Good. Write the unit with each result.")),
    (5, ("The approach is right; check the second step.", "Read the unit once more and correct question 3.")),
    (0, ("Please do it once more and see me in the tutorial hour.", "Come to the bridge class on Saturday.")),
)

#: What the generators call things in a school → in a college.
WORDS = {
    "Crayons, class pack": "Drawing pencils, class pack", "Playground": "Sports ground",
    "playground": "sports ground", "Child protection course": "Course on equal treatment",
    "primary block": "first-year block", "maths marks": "marks of the internal test",
    "School": "College", "school": "college", "Learners": "Students", "learners": "students", "Learner": "Student",
    "learner": "student", "Class teacher": "Tutor", "class teacher": "tutor", "Children": "Students",
    "children": "students", "your child": "the student", "my child": "my daughter", "My child": "My daughter",
    "Parents of Class 5": "Parents of the first batch",
    "young readers": "students",
    "Class 10 and 12": "the final year", "Class 12": "the final year",
    "homework": "assignments", "Homework": "Assignments", "science project": "design project",
    "We are three children in school.": "We are three children at home, and two of us study.",
}  # fmt: skip
