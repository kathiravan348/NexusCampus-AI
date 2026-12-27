"""All other modules of a demo institution (NEX-912), worked out after its people, lessons, money and campus year."""

from collections import defaultdict
from collections.abc import Callable
from datetime import date

from nexus.demo.admissions import Admissions
from nexus.demo.aid import Aid
from nexus.demo.alumni import Alumni
from nexus.demo.attendance import Rolls
from nexus.demo.building import Building
from nexus.demo.campus import Part
from nexus.demo.course_content import CourseContent
from nexus.demo.credits import Credits
from nexus.demo.early_years import EarlyYears
from nexus.demo.fees import Fees
from nexus.demo.governance import Governance
from nexus.demo.honours import Honours
from nexus.demo.hostel import Life
from nexus.demo.internships import Internships
from nexus.demo.kit import Kit
from nexus.demo.office_setup import OfficeSetup
from nexus.demo.online_tests import OnlineTests
from nexus.demo.placements import Placements
from nexus.demo.research import ResearchWork
from nexus.demo.structure import Tables
from nexus.demo.support import Support
from nexus.demo.syllabus import Syllabus, courses
from nexus.demo.test_series import TestSeries
from nexus.demo.voices import Voices
from nexus.demo.website import Website
from nexus.demo.year_end import YearEnd


class SchoolLife:
    def __init__(self, kit: Kit, fees: Fees, rolls: Rolls) -> None:
        all_ = courses(kit)
        syllabus = Syllabus(kit, all_)
        college = kit.school.college
        placing = Placements(kit, college.placing) if college and college.placing else None
        self.alumni = Alumni(kit, placing.hired if placing else {}) if kit.has("M70") else None
        self.parts: list[Part] = []
        # Parts that name rows of another one come after it.
        self.parts += [Admissions(kit), YearEnd(kit, fees)]
        if college:
            self.parts += [Credits(kit)] if kit.has("M42") else []
            self.parts += [Life(kit, college.hostel)] if college.hostel else []
            self.parts += [placing] if placing else []
            self.parts += [Internships(kit, college.interns)] if college.interns else []
            self.parts += [ResearchWork(kit, college.research)] if college.research else []
        self.parts += [self.alumni] if self.alumni else []
        self.parts += [syllabus]
        if kit.has("M30"):
            self.parts += [CourseContent(kit, syllabus), OnlineTests(kit, syllabus), Support(kit, all_)]
        if kit.school.prep:
            self.parts += [TestSeries(kit, kit.school.prep, syllabus, rolls)]
        others: tuple[tuple[str, Callable[[Kit], Part]], ...] = (
            ("M37", EarlyYears), ("M44", Voices), ("M91", Honours), ("M90", Governance), ("M87", Aid),
            ("M80", Building), ("M78", Website), ("M09", OfficeSetup),
        )  # fmt: skip
        self.parts += [part(kit) for module, part in others if kit.has(module)]

    def takings(self) -> dict[date, dict[str, int]]:
        return self.alumni.taken if self.alumni else {}

    def tables(self) -> Tables:
        return [table for part in self.parts for table in part.tables()]


def together(*all_: dict[date, dict[str, int]]) -> dict[date, dict[str, int]]:
    """Adds up what several parts have for the accounts, day by day."""
    days: dict[date, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for one in all_:
        for day, moved in one.items():
            for account, paise in moved.items():
                days[day][account] += paise
    return days
