"""Homes, learners, guardians and staff of one institution, played forward year by year (NEX-888).

Classes move up at each year-end, the last class leaves, a few learners go elsewhere, and new ones fill the free places.
A home may send a second or third child. The random numbers start from the institution, so each run gives the
same people."""

import random
from collections import defaultdict
from dataclasses import dataclass, field, replace
from datetime import date, timedelta

from nexus.demo.calendar import AcademicYear, add_years
from nexus.demo.institutions import Institution, Job, Level
from nexus.demo.names import BOYS, GIRLS, MEN, STREETS, WOMEN, Name, with_initial
from nexus.demo.teaching import Teaching, teach

TAMIL_SCRIPT = 0.12
SIBLING = 0.14
ONE_GUARDIAN = 0.02
MOVES_AWAY = 0.02
WITHOUT_EMAIL = 0.35


@dataclass
class Adult:
    id: str
    name: Name
    shown: str
    kind: str
    phone: str
    email: str | None
    born: date | None = None


@dataclass
class Home:
    id: str
    father: Name
    address: dict[str, str]
    guardians: list[Adult]
    children: list["Learner"] = field(default_factory=list)


@dataclass
class Place:
    year: int
    level: Level
    section: str
    status: str = "active"


@dataclass
class Learner:
    id: str
    number: str
    name: Name
    shown: str
    born: date
    home: Home
    joined_on: date
    places: list[Place]
    email: str | None = None
    status: str = "enrolled"
    left_on: date | None = None


@dataclass
class Staff:
    id: str
    adult: Adult
    job: Job
    started_on: date
    #: The subject of a teacher who gives only that one.
    expert: str = ""
    left_on: date | None = None
    left_reason: str | None = None

    def is_here(self, day: date) -> bool:
        return self.started_on <= day and (self.left_on is None or day <= self.left_on)


@dataclass(frozen=True)
class Community:
    homes: list[Home]
    learners: list[Learner]
    staff: list[Staff]
    teaching: Teaching
    #: Those who left in the years shown, and who came after each: profile of the new one → the one before.
    former: list[Staff] = field(default_factory=list)
    before: dict[str, Staff] = field(default_factory=dict)

    @property
    def everyone(self) -> list[Staff]:
        return [*self.staff, *self.former]


def phone(number: int) -> str:
    """`+910…`: no Indian number starts with 0 after the country code: nobody can be reached.."""
    return f"+910{(number * 7_368_787 + 123_456_789) % 1_000_000_000:09d}"


class _Builder:
    def __init__(self, school: Institution, years: tuple[AcademicYear, ...]) -> None:
        self.school = school
        self.years = years
        # Not a secret: the same start gives the same people on each run.
        self.random = random.Random(f"{school.key}:people")  # noqa: S311
        self.homes: list[Home] = []
        self.learners: list[Learner] = []
        self.adults = 0

    def adult(self, name: Name, kind: str, shown: str, email: str | None) -> Adult:
        self.adults += 1
        return Adult(f"per-{self.school.short}-a{self.adults:05d}", name, shown, kind, phone(self.adults), email)

    def home(self) -> Home:
        rng, father = self.random, self.random.choice(MEN)
        tamil = rng.random() < TAMIL_SCRIPT
        kinds = [("father", father), ("mother", rng.choice(WOMEN))]
        if rng.random() < ONE_GUARDIAN:
            kinds = [rng.choice(kinds)]
        number = len(self.homes) + 1
        guardians = []
        for kind, name in kinds:
            # A married woman usually carries the first letter of her husband's name.
            before = rng.choice(MEN) if kind == "father" else father
            email = None if rng.random() < WITHOUT_EMAIL else f"{name.latin.lower()}.{number}@family.test"
            guardians.append(self.adult(name, kind, with_initial(name, before, tamil=tamil), email))
        home = Home(
            id=f"hhd-{self.school.short}-{number:05d}",
            father=father,
            address={
                "line1": f"{rng.randint(1, 240)}, {rng.choice(STREETS)}",
                "city": self.school.city,
                "region": "Tamil Nadu",
                "postalCode": self.school.postal_code,
                "countryCode": "IN",
            },
            guardians=guardians,
        )
        self.homes.append(home)
        return home

    def _home_for(self, level: Level) -> Home:
        """Now and then the home of a learner two or more classes apart who is still here."""
        if self.random.random() < SIBLING and self.learners:
            for _ in range(20):
                other = self.random.choice(self.learners)
                ages = [child.places[-1].level.age for child in other.home.children]
                if other.status == "enrolled" and len(ages) < 3 and all(abs(age - level.age) >= 2 for age in ages):
                    return other.home
        return self.home()

    def join(self, level: Level, section: str, year: AcademicYear, joined_on: date) -> None:
        rng, home = self.random, self._home_for(level)
        taken = {child.name for child in home.children}
        name = rng.choice([n for n in rng.choice((BOYS, GIRLS)) if n not in taken])
        born = add_years(year.starts_on, -level.age) - timedelta(rng.randint(0, 360))
        count = len(self.learners) + 1
        learner = Learner(
            id=f"lrn-{self.school.short}-{count:05d}",
            number=f"{self.school.short.upper()}-{joined_on.year}-{count:05d}",
            name=name,
            shown=with_initial(name, home.father, tamil=rng.random() < TAMIL_SCRIPT),
            born=born,
            home=home,
            joined_on=joined_on,
            places=[Place(year.index, level, section)],
        )
        home.children.append(learner)
        self.learners.append(learner)

    def _joined_before(self, level: Level, year: AcademicYear) -> date:
        """Learners of the first year shown came at the start of some earlier one."""
        before = self.school.levels[: self.school.levels.index(level)]
        school_years = sum(one.track == level.track for one in before)
        return add_years(year.starts_on, -self.random.randint(0, school_years))

    def _move_up(self, last: AcademicYear, year: AcademicYear) -> dict[tuple[str, str], int]:
        """Year-end of `last`; returns how many places of each section of `year` are taken."""
        levels, taken = self.school.levels, defaultdict[tuple[str, str], int](int)
        for learner in self.learners:
            if learner.status != "enrolled":
                continue
            place = learner.places[-1]
            place.status = "completed"
            above = levels[levels.index(place.level) + 1 :]
            level = next((one for one in above if one.track == place.level.track), None)
            free = [s for s in level.sections if taken[level.code, s] < level.size] if level else []
            if not level or not free or self.random.random() < MOVES_AWAY:
                learner.status = "transferred_out" if level else "graduated"
                learner.left_on = last.ends_on
                continue
            same = place.section in level.sections
            section = place.section if same and place.section in free else self.random.choice(free)
            taken[level.code, section] += 1
            learner.places.append(Place(year.index, level, section))
        return taken

    def play(self) -> None:
        for year in self.years:
            taken = (
                self._move_up(self.years[year.index - 1], year)
                if year.index
                else defaultdict[tuple[str, str], int](int)
            )
            for level in self.school.levels:
                for section in level.sections:
                    for _ in range(level.size - taken[level.code, section]):
                        joined = year.starts_on if year.index else self._joined_before(level, year)
                        self.join(level, section, year, joined)

    def staff(self) -> list[Staff]:
        people: list[Staff] = []
        used: set[str] = set()
        for job in self.school.jobs:
            subjects = [subject for subject, count in job.experts.items() for _ in range(count)]
            for nth in range(job.count):
                men = self.random.random() < (0.35 if job.teaching else 0.6)
                name, before = self.random.choice(MEN if men else WOMEN), self.random.choice(MEN)
                mail = f"{name.latin}.{before.latin[0]}".lower()
                if mail in used:
                    mail = f"{mail}{len(people)}"
                used.add(mail)
                adult = self.adult(name, "staff", with_initial(name, before), f"{mail}@{self.school.domain}")
                age = self.random.randint(26, 57)
                adult.born = add_years(self.years[-1].starts_on, -age) - timedelta(self.random.randint(0, 360))
                # Nobody started before the age of 23, and nobody after the first year shown.
                started = add_years(self.years[0].starts_on, -self.random.randint(0, min(14, age - 25)))
                expert = subjects[nth] if subjects else ""
                people.append(Staff(f"rp-{self.school.short}-s{len(people) + 1:04d}", adult, job, started, expert))
        return people

    def hand_over(self, staff: list[Staff]) -> dict[str, Staff]:
        """Lets some posts change hands; returns who had them before, by the profile of the one who has them now."""
        rng = random.Random(f"{self.school.key}:handovers")  # noqa: S311
        before: dict[str, Staff] = {}
        for number, one in enumerate(self.school.staff_plan.handovers, 1):
            new = [s for s in staff if s.job.code == one.job and s.expert == one.expert][one.nth]
            year = self.years[one.year]
            left_on = year.terms[one.term - 1].ends_on if one.term else self.years[one.year - 1].ends_on
            name, father = rng.choice(MEN if rng.random() < 0.4 else WOMEN), rng.choice(MEN)
            mail = f"{name.latin}.{father.latin[0]}.f{number}@{self.school.domain}".lower()
            adult = self.adult(name, "staff", with_initial(name, father), mail)
            age = 58 if one.reason == "retired" else rng.randint(27, 45)
            adult.born = add_years(left_on, -age) - timedelta(rng.randint(5, 300))
            started = add_years(self.years[0].starts_on, -rng.randint(0, 2 if age < 58 else 20))
            id_ = f"rp-{self.school.short}-s{len(staff) + number:04d}"
            before[new.id] = Staff(id_, adult, new.job, started, new.expert, left_on, one.reason)
            new.started_on = year.terms[one.term].starts_on
        return before


def _as_it_was(
    teaching: Teaching, years: tuple[AcademicYear, ...], before: dict[str, Staff], new: list[Staff]
) -> Teaching:
    """Classes of the years before a teacher came belong to the one who had the post."""
    old = {
        (year.index, one.id): before[one.id].id
        for one in new
        if one.id in before
        for year in years
        if year.ends_on < one.started_on
    }
    return Teaching(
        tuple(replace(one, teacher=old.get((one.year, one.teacher), one.teacher)) for one in teaching.lessons),
        {key: old.get((key[0], teacher), teacher) for key, teacher in teaching.leaders.items()},
    )


def build(school: Institution, years: tuple[AcademicYear, ...]) -> Community:
    builder = _Builder(school, years)
    builder.play()
    staff = builder.staff()
    before = builder.hand_over(staff)
    teaching = _as_it_was(teach(school, years, staff), years, before, staff)
    return Community(builder.homes, builder.learners, staff, teaching, list(before.values()), before)
