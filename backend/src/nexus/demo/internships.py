"""Weeks that students spend in firms, on sites or in hospitals (M68), NEX-902, with logbook and reviews."""

from datetime import date, timedelta

from nexus.demo.attendance import at
from nexus.demo.college_life import Interns, Stay
from nexus.demo.kit import RUPEE, Kit, stamp
from nexus.demo.people import Learner, Place
from nexus.demo.structure import Tables

BOSSES = ("Bharath Kumar", "Uma Maheswari", "Stephen Raj", "Nazreen Banu", "Ilango Selvam", "Geetha Raman")
SAID = ("Learns fast and asks when something is unclear.", "Good work. Reports could be shorter.",
        "Reliable. We would like to have more students like this.")  # fmt: skip
ENDED = "The firm closed the site. The student went on with a project at the college."


class Internships:
    def __init__(self, kit: Kit, plan: Interns) -> None:
        self.kit, self.plan, self.random = kit, plan, kit.random("interns")
        for stay in plan.stays:
            for year in kit.years:
                first = year.ends_on + timedelta(3) if not stay.begins else year.starts_on + timedelta(7 * stay.begins)
                monday = first + timedelta(-first.weekday() % 7)
                if kit.start <= monday <= kit.today + timedelta(28):
                    for learner, place in kit.here[year.index]:
                        chosen = place.level.code in stay.levels and learner.status != "transferred_out"
                        if chosen and (learner in kit.focus or self.random.random() < stay.share):
                            self.one(stay, learner, place, monday, kit.teacher_of(year, place))

    def one(self, stay: Stay, learner: Learner, place: Place, monday: date, mentor: str) -> None:
        kit, rng = self.kit, self.random
        lessons = [x.expert for x in place.level.lessons_of(place.section) if x.expert in self.plan.hosts]
        field = place.level.track if place.level.track in self.plan.hosts else max(lessons, key=lessons.count)
        id_, host = kit.next_id("int", "internships"), rng.choice(self.plan.hosts[field])
        end = monday + timedelta(7 * stay.weeks - 2)
        state = "planned" if monday >= kit.today else "active" if end >= kit.today else "completed"
        broken = state == "completed" and rng.random() < 0.006
        boss, made = rng.choice(BOSSES), at(min(monday - timedelta(25), kit.back(1)), 11)
        site = "".join(x for x in host.lower().split()[0] if x.isalpha())
        moved = {"planned": made, "active": at(monday, 10), "completed": at(min(end + timedelta(4), kit.back(1)), 15)}
        kit.add("internships", id=id_, learner_id=learner.id, kind=stay.kind, host_name=host, recruiter_id=None,
                role=rng.choice(self.plan.roles[field]), supervisor_name=boss,
                supervisor_email=f"{boss.split()[0].lower()}@{site}.example.com", mentor_staff_profile_id=mentor,
                starts_on=monday, ends_on=end, required_hours=stay.weeks * stay.hours, credits=stay.credits,
                stipend_monthly=stay.stipend * RUPEE or None, currency="INR" if stay.stipend else None,
                status="terminated" if broken else state, terminated_reason=ENDED if broken else None,
                created_at=made, updated_at=max(made, moved[state]))  # fmt: skip
        weeks = [monday + timedelta(7 * n) for n in range(stay.weeks if not broken else stay.weeks // 2)]
        self.logbook(id_, field, stay, [week for week in weeks if week + timedelta(5) < kit.today])
        if state == "completed" and not broken:
            self.review(id_, "final", at(min(end + timedelta(rng.randint(0, 5)), kit.back(1)), 16))
        if stay.weeks >= 8 and monday + timedelta(7 * stay.weeks // 2) < kit.today:
            self.review(id_, "mid", at(monday + timedelta(7 * stay.weeks // 2), 16))
        if state == "completed" and not broken and rng.random() < 0.03:
            self.summary(id_, weeks[0], weeks[-1], mentor)

    def logbook(self, internship: str, field: str, stay: Stay, weeks: list[date]) -> None:
        kit, rng = self.kit, self.random
        notes = self.plan.weeks[field]
        for nth, week in enumerate(weeks):
            tasks, learnt = notes[nth % len(notes)]
            written = at(week + timedelta(5), 18, rng.randint(0, 59))
            seen, recent = written + timedelta(days=2, hours=-8), (kit.today - week).days < 14
            state = "submitted" if recent else "returned" if rng.random() < 0.01 else "approved"
            id_ = kit.next_id("log", "logbook_entries")
            kit.add("logbook_entries", id=id_, internship_id=internship, week_starting=week, tasks=tasks,
                    learning=learnt, hours=stay.hours - rng.choice((0, 0, 0, 2, 4)), status=state,
                    supervisor_comment="Please add the days and what you did "
                    "yourself." if state == "returned" else None,
                    approved_at=seen if state == "approved" else None, client_id=stamp(id_), device_id=None,
                    created_at=written, updated_at=written if recent else seen)  # fmt: skip

    def review(self, internship: str, stage: str, when: object) -> None:
        rng = self.random
        scores = [rng.choices((5, 4, 3, 2), (30, 45, 21, 4))[0] for _ in self.plan.criteria]
        self.kit.add("employer_reviews", id=self.kit.next_id("emr", "employer_reviews"), internship_id=internship,
                     stage=stage, ratings=[{"criterion": name, "score": score} for name, score in
                                           zip(self.plan.criteria, scores, strict=True)],
                     comments=rng.choice(SAID) if min(scores) > 2 else "Needs to come on time and to ask more.",
                     recommend_hire=sum(scores) >= 16, submitted_via="portal_link" if rng.random() < 0.7 else
                     "mentor_entry", submitted_at=when)  # fmt: skip

    def summary(self, internship: str, first: date, last: date, mentor: str) -> None:
        """A draft of the assistant; the mentor decides."""
        kit, rng = self.kit, self.random
        made = at(min(last + timedelta(8), kit.back(1)), 9)
        kit.add("logbook_summaries", id=kit.next_id("lgs", "logbook_summaries"), internship_id=internship,
                from_week=first, to_week=last, summary="Worked in the team from the first week and took over a small "
                "part "
                "of the work. All weeks are written up.", reasons=["Taken from the weeks that were approved."],
                decision=rng.choice(("accepted", "edited")), decided_by_staff_profile_id=mentor,
                decided_at=made + timedelta(hours=6), created_at=made)  # fmt: skip

    def tables(self) -> Tables:
        return self.kit.tables("internships", "logbook_entries", "employer_reviews", "logbook_summaries")
