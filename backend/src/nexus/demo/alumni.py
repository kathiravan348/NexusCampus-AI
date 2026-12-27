"""Former students, their meetings and what they give (M70), NEX-912."""

from collections import defaultdict
from collections.abc import Mapping
from datetime import date, timedelta

from nexus.demo.attendance import at
from nexus.demo.calendar import SUNDAY
from nexus.demo.chart import BANK, GIFTS
from nexus.demo.kit import RUPEE, Kit, digits
from nexus.demo.names import BOYS, GIRLS, MEN, with_initial
from nexus.demo.people import phone
from nexus.demo.rows import learner_person
from nexus.demo.structure import Tables, program_id

PHONES_FROM = 900_000
CITIES = (("Chennai", 30), ("Madurai", 22), ("Coimbatore", 14), ("Bengaluru", 14), ("Tiruchirappalli", 6),
          ("Hyderabad", 4), ("Salem", 4), ("Tirunelveli", 4))  # fmt: skip
ABROAD = (("Singapore", "SG"), ("Dubai", "AE"), ("London", "GB"), ("Toronto", "CA"))
EMPLOYERS = (
    "Government school", "Own business", "District hospital", "Public sector bank", "Software company", "Textile mill",
    "Engineering firm", "Electricity board", "Accounts office", "Architect's office", "University", "Pharmacy",
)  # fmt: skip
FUNDS = (
    ("Scholarship fund", "Fees of learners whose family cannot pay them", True, 1_850_000),
    ("Library fund", "New books and reading corners", True, 420_000),
    ("General fund", "Whatever is needed most", False, 960_000),
)
#: Title, number of the fund, goal in rupees, school year and month after its start, status.
CAMPAIGNS = (
    ("Books for every class", 1, 300_000, 0, 7, "closed"),
    ("A scholarship for ten", 0, 500_000, 1, 2, "closed"),
    ("Smart boards for the old block", 2, 600_000, 2, 2, "live"),
)
#: Title, form, place, seats, days from today and status.
MEETINGS = (
    ("Reunion day", "in_person", "Assembly hall", 400, -560, "completed"),
    ("Career evening with former students", "hybrid", "Seminar hall", 150, -330, "completed"),
    ("Reunion day", "in_person", "Assembly hall", 400, -195, "completed"),
    ("Talk: how I found my first job", "online", None, 300, -40, "completed"),
    ("Reunion of the last ten years", "in_person", "Assembly hall", 400, 28, "published"),
    ("Sports day of former students", "in_person", "Playground", 200, 75, "draft"),
)
EARLIER_YEARS, EACH_YEAR, WRITES_BACK = 12, 45, 0.62


class Alumni:
    def __init__(self, kit: Kit, hired: Mapping[str, tuple[str, str]] | None = None) -> None:
        #: Former student → firm and role that the placement office knows of.
        self.hired = hired or {}
        self.kit, self.random = kit, kit.random("alumni")
        self.reachable: list[str] = []
        self.taken: dict[date, dict[str, int]] = defaultdict(lambda: defaultdict(int))
        for back in range(EARLIER_YEARS, 0, -1):
            for _ in range(kit.school.sized(EACH_YEAR)):
                father = self.random.choice(MEN)
                name = with_initial(self.random.choice(self.random.choice((BOYS, GIRLS))), father)
                self.one(name, kit.years[0].starts_on.year - back + 1, self.random.choice(kit.school.finals).program)
        for learner in kit.community.learners:
            if learner.status == "graduated" and learner.left_on:
                program = learner.places[-1].level.program
                self.one(learner.shown, learner.left_on.year, program, learner.id, learner_person(learner))
        self.money()
        self.meetings()

    def one(self, name: str, year: int, program: str, learner: str | None = None, person: str | None = None) -> None:
        kit, rng, number = self.kit, self.random, len(self.kit.rows["alumni"]) + 1
        id_ = f"alm-{kit.school.short}-{number:05d}"
        working, agreed = year < kit.today.year - 3, rng.random() < WRITES_BACK
        city, country = rng.choices(CITIES, [share for _, share in CITIES])[0][0], "IN"
        if working and rng.random() < 0.06:
            city, country = rng.choice(ABROAD)
        joined = at(kit.start + timedelta(rng.randint(3, 60)), 12)
        if learner:
            joined = at(min(date(year, 7, 1), kit.today - timedelta(3)), 12, rng.randint(0, 59))
        kit.add(
            "alumni",
            id=id_,
            person_id=person,
            learner_id=learner,
            name=name,
            graduation_year=year,
            programme_id=program_id(kit.school, program),
            email=f"alumni.{number}@family.test" if agreed or rng.random() < 0.4 else None,
            phone=phone(PHONES_FROM + number) if agreed else None,
            consent_to_contact=agreed,
            consent_at=joined if agreed else None,
            city=city,
            country=country,
            employer=self.hired[learner][0]
            if learner and learner in self.hired
            else rng.choice(EMPLOYERS)
            if working and rng.random() < 0.7
            else None,
            status="active" if agreed or rng.random() < 0.9 else "unsubscribed",
            created_at=joined,
            updated_at=joined,
        )
        if agreed and working:
            self.reachable.append(id_)

    def money(self) -> None:
        kit, short, opened = self.kit, self.kit.school.short, at(self.kit.start, 10)
        for number, (name, purpose, restricted, corpus) in enumerate(FUNDS):
            kit.add("endowment_funds", id=f"fnd-{short}-{number}", name=name, purpose=purpose, restricted=restricted,
                    currency="INR", corpus=corpus * RUPEE, created_at=opened)  # fmt: skip
        for number, (title, fund, goal, year, month, status) in enumerate(CAMPAIGNS):
            starts = kit.years[year].starts_on + timedelta(30 * month)
            made = at(starts - timedelta(10), 11)
            kit.add("campaigns", id=f"cmp-{short}-{number}", title=title, fund_id=f"fnd-{short}-{fund}",
                    goal=goal * RUPEE, currency="INR", starts_on=starts, ends_on=starts + timedelta(270), status=status,
                    created_at=made, updated_at=made)  # fmt: skip
            days = [starts + timedelta(n) for n in range(270) if kit.start < starts + timedelta(n) < kit.today]
            for _ in range(kit.school.sized(len(days) * 70 / 270)):
                self.gift(self.random.choice(days), f"cmp-{short}-{number}", f"fnd-{short}-{fund}")
        for _ in range(kit.school.sized(60)):
            self.gift(self.random.choice(kit.days)[1], None, f"fnd-{short}-2")
        self.number_receipts()

    def gift(self, day: date, campaign: str | None, fund: str) -> None:
        kit, rng, id_ = self.kit, self.random, self.kit.next_id("don", "donations")
        method = rng.choices(("online", "bank_transfer", "cheque"), (6, 3, 1))[0]
        amount = rng.choices((500, 1_000, 2_500, 5_000, 10_000, 25_000), (20, 30, 20, 16, 10, 4))[0] * RUPEE
        former = rng.random() < 0.85
        kit.add(
            "donations",
            id=id_,
            alumnus_id=rng.choice(self.reachable) if former else None,
            donor_name=None if former else rng.choice(("Friends of the school", "Parents of Class 5", "A local shop")),
            campaign_id=campaign,
            fund_id=fund,
            amount=amount,
            currency="INR",
            method=method,
            provider_reference=f"pay_demo_{digits(id_, 12)}" if method == "online" else None,
            anonymous=rng.random() < 0.1,
            receipt_number="",
            received_at=at(day, rng.randint(9, 20), rng.randint(0, 59)),
        )
        self.taken[day][BANK] += amount
        self.taken[day][GIFTS] -= amount

    def number_receipts(self) -> None:
        for number, row in enumerate(sorted(self.kit.rows["donations"], key=lambda one: one["received_at"]), 1):
            row["receipt_number"] = f"DON-{number:05d}"

    def meetings(self) -> None:
        for title, mode, venue, seats, days, status in MEETINGS:
            day = self.kit.today + timedelta(days)
            day += timedelta(SUNDAY - 1 - day.weekday())
            self.kit.add(
                "alumni_events",
                id=self.kit.next_id("alv", "alumni_events"),
                title=title,
                mode=mode,
                venue=venue,
                capacity=seats,
                starts_at=at(day, 16),
                ends_at=at(day, 19),
                status=status,
                created_at=at(min(day - timedelta(40), self.kit.today - timedelta(2)), 12),
            )

    def tables(self) -> Tables:
        return self.kit.tables("alumni", "endowment_funds", "campaigns", "donations", "alumni_events")
