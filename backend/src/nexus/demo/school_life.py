"""All other modules of a demo institution (NEX-912), worked out after its people, lessons, money and campus year."""

from collections import defaultdict
from datetime import date

from nexus.demo.admissions import Admissions
from nexus.demo.aid import Aid
from nexus.demo.alumni import Alumni
from nexus.demo.building import Building
from nexus.demo.course_content import CourseContent
from nexus.demo.early_years import EarlyYears
from nexus.demo.fees import Fees
from nexus.demo.governance import Governance
from nexus.demo.honours import Honours
from nexus.demo.kit import Kit
from nexus.demo.office_setup import OfficeSetup
from nexus.demo.online_tests import OnlineTests
from nexus.demo.structure import Tables
from nexus.demo.support import Support
from nexus.demo.syllabus import Syllabus, courses
from nexus.demo.voices import Voices
from nexus.demo.website import Website
from nexus.demo.year_end import YearEnd


class SchoolLife:
    def __init__(self, kit: Kit, fees: Fees) -> None:
        all_ = courses(kit)
        syllabus = Syllabus(kit, all_)
        self.alumni = Alumni(kit)
        # Parts that name rows of another one come after it.
        self.parts = (
            Admissions(kit),
            YearEnd(kit, fees),
            self.alumni,
            syllabus,
            CourseContent(kit, syllabus),
            OnlineTests(kit, syllabus),
            EarlyYears(kit),
            Support(kit, all_),
            Voices(kit),
            Honours(kit),
            Governance(kit),
            Aid(kit),
            Building(kit),
            Website(kit),
            OfficeSetup(kit),
        )

    def takings(self) -> dict[date, dict[str, int]]:
        return self.alumni.taken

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
