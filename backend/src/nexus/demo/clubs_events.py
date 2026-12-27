"""Events, clubs and houses (M64, NEX-911)."""

from datetime import date, timedelta

from nexus.demo.attendance import at
from nexus.demo.calendar import AcademicYear
from nexus.demo.campus_plan import Occasion
from nexus.demo.kit import Kit, clock, stamp, unique
from nexus.demo.people import Learner
from nexus.demo.rows import learner_profile
from nexus.demo.structure import Tables


class ClubsEvents:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.random = kit, kit.random("events")
        #: House of a learner, from the first letter of the year they came until they leave.
        houses = len(kit.plan.houses)
        self.house = {one.id: nth % houses for nth, one in enumerate(kit.community.learners)} if houses else {}
        #: Title and day → event, for the matches that belong to one.
        self.events: dict[tuple[str, date], str] = {}
        for number, (name, colour) in enumerate(kit.plan.houses, 1):
            kit.add("houses", id=self.house_id(number - 1), name=name, colour=colour, active=True)
        self.clubs()
        self.occasions()
        if houses:
            self.points()

    def house_id(self, number: int) -> str:
        return f"hse-{self.kit.school.short}-{number + 1}"

    def clubs(self) -> None:
        kit, rng = self.kit, self.random
        for number, club in enumerate(kit.plan.clubs, 1):
            id_ = f"clb-{kit.school.short}-{number:02d}"
            kit.add(
                "clubs",
                id=id_,
                name=club.name,
                category=club.category,
                meeting_pattern=club.meets,
                max_members=club.size + 10,
                active=True,
            )
            for position, one in enumerate(rng.sample(kit.duty.staff(club.job), 2)):
                leader = one if one.left_on is None else kit.duty.first(club.job, kit.today)
                if position == 0 or leader is one:
                    kit.add("club_leaders", club_id=id_, position=position, staff_profile_id=leader.id)
            for year in kit.years:
                self.members(id_, year, club.size, club.from_age, number)

    def members(self, club: str, year: AcademicYear, size: int, from_age: int, number: int) -> None:
        kit, rng = self.kit, self.random
        fit = kit.of_age(year, from_age)
        chosen = rng.sample(fit, min(size, len(fit)))
        for nth, one in enumerate(kit.focus):
            if number % 3 == nth and one not in chosen and one in kit.of_age(year, from_age):
                chosen.append(one)
        first = max(year.starts_on, kit.start)
        for nth, one in enumerate(chosen):
            joined = first + timedelta(rng.randint(3, 25))
            left = year.ends_on if year is not kit.years[-1] else None
            if left is None and rng.random() < 0.04:
                left = kit.today - timedelta(rng.randint(1, 20))
            if joined >= kit.today or joined > year.ends_on or (left and left < joined):
                continue
            kit.add(
                "club_memberships",
                id=kit.next_id("clm", "club_memberships"),
                club_id=club,
                learner_id=one.id,
                role="captain" if nth == 0 else "secretary" if nth == 1 else "member",
                joined_on=joined,
                left_on=left,
            )

    def occasions(self) -> None:
        kit = self.kit
        for year in kit.years:
            for one in kit.plan.occasions:
                if (day := kit.nth_day(year, one.day)) is not None:
                    self.occasion(year, day, one)

    def occasion(self, year: AcademicYear, day: date, one: Occasion) -> None:
        kit, rng = self.kit, self.random
        ahead = (day - kit.today).days
        id_, over = kit.next_id("evt", "campus_events"), kit.duty.past(day)
        made = at(min(day - timedelta(35), kit.today - timedelta(3)), 12, 0)
        ends = clock(day, one.end)
        self.events[one.title, day] = id_
        kit.add(
            "campus_events",
            id=id_,
            campus_id=kit.school.campus_id,
            title=one.title,
            kind=one.kind,
            starts_at=clock(day, one.start),
            ends_at=ends,
            venue=one.venue,
            audiences=list(one.audiences),
            capacity=None,
            status="completed" if over else "published" if ahead < 60 else "draft",
            created_by_staff_profile_id=kit.duty.head.id,
            created_at=made,
            updated_at=ends if over else made,
        )
        if one.share and ahead < 45:
            here = [learner for learner, _ in kit.here[year.index]]
            chosen = rng.sample(here, round(len(here) * one.share * (1 if over else 0.4)))
            for learner in unique((x for x in kit.focus if kit.place(x, year)), chosen):
                self.sign_up(id_, learner, day, made.date())
        for place, points in enumerate(one.points if over else ()):
            kit.add(
                "house_points",
                id=kit.next_id("hsp", "house_points"),
                house_id=self.house_id((day.day + place) % len(kit.plan.houses)),
                points=points,
                reason=f"{one.title}, place {place + 1}",
                event_id=id_,
                awarded_by_staff_profile_id=kit.duty.first(kit.plan.sports, day).id,
                at=ends,
            )

    def sign_up(self, event: str, one: Learner, day: date, first: date) -> None:
        kit, rng = self.kit, self.random
        last = min(day, kit.today) - timedelta(1)
        asked = at(first + timedelta(rng.randint(0, max(0, (last - first).days))), rng.randint(16, 20), 10)
        state = "registered"
        if kit.duty.past(day):
            state = rng.choices(("attended", "no_show", "cancelled"), (92, 5, 3))[0]
        came = at(day, 8, 30) + timedelta(seconds=rng.randint(0, 1800)) if state == "attended" else None
        id_ = kit.next_id("evr", "event_registrations")
        kit.add(
            "event_registrations",
            id=id_,
            event_id=event,
            attendee_kind="learner",
            attendee_ref_id=learner_profile(one),
            status=state,
            ticket_count=1,
            payment="free",
            checked_in_at=came,
            client_id=stamp(id_),
            created_at=asked,
            updated_at=came or asked,
        )

    def points(self) -> None:
        kit, rng = self.kit, self.random
        for year, day in kit.days:
            for _ in range(rng.randint(1, 6)):
                one, place = rng.choice(kit.here[year.index])
                if rng.random() < 0.03:
                    one = rng.choice(kit.focus)
                    place = kit.place(one, year) or place
                if one.joined_on > day or kit.place(one, year) is None:
                    continue
                kit.add(
                    "house_points",
                    id=kit.next_id("hsp", "house_points"),
                    house_id=self.house_id(self.house[one.id]),
                    points=rng.choice((1, 2, 2, 5)),
                    reason=rng.choice(kit.plan.praise)[1],
                    learner_id=one.id,
                    awarded_by_staff_profile_id=kit.teacher_of(year, place),
                    at=at(day, rng.randint(9, 15), rng.randint(0, 59)),
                )

    def tables(self) -> Tables:
        rows = self.kit.rows["house_points"]
        for row in rows:
            row.setdefault("learner_id", None)
            row.setdefault("event_id", None)
        self.kit.rows["house_points"] = [dict(sorted(row.items())) for row in sorted(rows, key=lambda r: r["at"])]
        return self.kit.tables(
            "houses",
            "clubs",
            "club_leaders",
            "club_memberships",
            "campus_events",
            "event_registrations",
            "house_points",
        )
