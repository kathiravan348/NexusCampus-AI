"""Two placement seasons of a college (M67), NEX-902: firms, drives, rounds, offers and talks about work."""

from dataclasses import dataclass, field
from datetime import date, timedelta
from hashlib import sha256

from nexus.demo.attendance import at
from nexus.demo.calendar import AcademicYear
from nexus.demo.college_life import Company, Placing
from nexus.demo.kit import RUPEE, Kit
from nexus.demo.people import Learner, Place
from nexus.demo.rows import learner_person
from nexus.demo.structure import Tables, program_id

THOUSAND = 1_000 * RUPEE
ROUNDS = ("Aptitude test", "Technical interview", "Personal interview")
#: School days between the drives, the first one of a season, and days from its opening to each step.
FIRST_DAY, APPLY, STEP = 12, 9, 4
#: Share of those who may apply that does.
KEEN = 0.42
PERSONS = ("Anand Raghavan", "Shalini Mohan", "Feroz Khan", "Deepa Natarajan", "Joel Mathew", "Revathi Kannan")
TOPICS = (
    ("Which job fits me", "Likes to explain things. Product support and training came up.", "Talk to two former "
    "students."),
    ("Higher studies or a job", "Would like an M.E.; the family hopes for a job first.", "Collect dates of the "
    "entrance exams."),
    ("Getting ready for interviews", "Knows the subject, speaks too fast.", "Two mock interviews next week."),
    ("Not selected three times", "Aptitude test is the hurdle each time.", "Practise 30 minutes a day; meet in two "
    "weeks."),
    ("Two offers", "Compared place of work, pay and what can be learnt.", "Decide by Friday and tell the office."),
)  # fmt: skip
ADVICE = (
    ("Projects", "Say what you did yourself in the project, not only what the group did."),
    ("Skills", "Put the three tools you know best first and leave out the others."),
    ("Summary", "Two lines are enough: what you study and what work you look for."),
    ("Education", "Add the average of the last semester."),
    ("Internship", "Write one result in numbers."),
)


@dataclass
class _Drive:
    id: str
    company: Company
    opens: date
    #: Last day of each round.
    steps: tuple[date, ...]
    status: str
    applied: list[Learner] = field(default_factory=list)


class Placements:
    def __init__(self, kit: Kit, plan: Placing) -> None:
        self.kit, self.plan, self.random = kit, plan, kit.random("placement")
        self.finals = {level.code for level in kit.school.finals}
        self.resumes: dict[str, str] = {}
        #: Student → firm and role of the offer that was taken; former students keep it as their work.
        self.hired: dict[str, tuple[str, str]] = {}
        for nth, company in enumerate(plan.companies, 1):
            day = at(kit.start - timedelta(40 + nth), 11)
            person = PERSONS[nth % len(PERSONS)]
            mail = "".join(x for x in company.name.lower().split()[0] if x.isalpha())
            kit.add("recruiters", id=f"rec-{kit.school.short}-{nth}", name=company.name, sector=company.sector,
                    website=f"https://{mail}.example.com", contact_name=person,
                    contact_email=f"{person.split()[0].lower()}@{mail}.example.com",
                    status="blocked" if nth == len(plan.companies) else "active", created_at=day)  # fmt: skip
        for year in kit.years[1:]:
            self.season(year)
        self.talks()

    def officer(self, day: date) -> str:
        return self.kit.duty.first(self.plan.officer, day).id

    def season(self, year: AcademicYear) -> None:
        kit = self.kit
        people = [(one, place) for one, place in kit.here[year.index] if place.level.code in self.finals]
        # The blocked firm at the end of the list came once and is not asked again.
        firms = self.plan.companies if year.index == 1 else self.plan.companies[:-1]
        days = [day for day in year.school_days() if day.isoweekday() < 6]
        gap = max(1, (len(days) - 60) // len(firms))
        for nth, company in enumerate(firms):
            opens = days[FIRST_DAY + nth * gap]
            closes = days[FIRST_DAY + nth * gap + APPLY]
            steps = tuple(days[FIRST_DAY + nth * gap + APPLY + STEP * step] for step in (1, 2, 3))
            if opens < kit.start:
                continue
            today = kit.today
            status = ("draft" if opens >= today else "open" if closes >= today
                      else "completed" if steps[-1] < today else "closed")  # fmt: skip
            if status == "draft" and (opens - today).days > 60:
                continue
            drive = _Drive(f"drv-{kit.school.short}-{year.index}{nth + 1:02d}", company, opens, steps, status)
            tracks = company.tracks or tuple({place.level.track for _, place in people})
            programs = {level.program for level in kit.school.finals if level.track in tracks}
            made = at(min(opens, kit.back(1)) - timedelta(6), 10)
            kit.add("placement_drives", id=drive.id, recruiter_id=f"rec-{kit.school.short}-{nth + 1}",
                    title=f"{company.roles[0]}, batch of {year.ends_on.year}", roles=list(company.roles),
                    mode="virtual" if nth % 4 == 3 else "off_campus" if nth % 9 == 5 else "on_campus",
                    opens_at=at(opens, 9), closes_at=at(closes, 18),
                    eligible_programme_ids=[program_id(kit.school, x) for x in kit.school.programs if x in programs],
                    min_grade_point_bps=company.needs * 100, graduation_years=[year.ends_on.year],
                    max_active_backlogs=0 if company.needs >= 65 else 2, rounds=list(ROUNDS),
                    ctc_min=company.pay[0] * THOUSAND, ctc_max=company.pay[1] * THOUSAND, currency="INR", status=status,
                    created_at=made, updated_at=max(made, at(min(steps[-1], kit.back(1)), 18)))  # fmt: skip
            if status != "draft":
                # Whoever signs in as a student may try a little below the line, so that the page is not empty.
                easy = kit.focus if company.needs <= 65 else ()
                able = [
                    (one, place)
                    for one, place in people
                    if place.level.track in tracks and (kit.average(one) >= company.needs or one in easy)
                ]
                self.apply(drive, able, closes)

    def resume(self, learner: Learner, day: date) -> str:
        """Only the entry: the demo keeps no files."""
        if learner.id not in self.resumes:
            kit, id_ = self.kit, f"pfl-{learner.id.removeprefix('lrn-')}"
            made = at(day, 8, 10)
            kit.add("placement_files", id=id_, kind="resume", learner_id=learner.id, application_id=None,
                    content_type="application/pdf", size_bytes=self.random.randint(80_000, 420_000),
                    sha256=sha256(id_.encode()).hexdigest(), object_key=f"placement/{id_}.pdf",
                    uploaded_by_learner_id=learner.id, uploaded_by_staff_profile_id=None,
                    uploaded_by_user_id="usr" + learner_person(learner).removeprefix("per"),
                    expires_at=made + timedelta(hours=1), completed_at=made + timedelta(minutes=2),
                    created_at=made)  # fmt: skip
            self.resumes[learner.id] = id_
        return self.resumes[learner.id]

    def apply(self, drive: _Drive, able: list[tuple[Learner, Place]], closes: date) -> None:
        kit, rng, company = self.kit, self.random, drive.company
        keen = [one for one, _ in able if one.id not in self.hired and (rng.random() < KEEN or one in kit.focus)]
        last = min(closes, kit.back(1))
        span = max(0, (last - drive.opens).days)
        # The best have better chances, but not always.
        order = sorted(keen, key=lambda one: -kit.average(one) + rng.gauss(0, 7))
        offers = max(1, round(len(order) * company.takes))
        #: How many are still in after the test and after the talk about the subject.
        left = (offers * 4, offers * 2, offers)
        done = sum(day < kit.today for day in drive.steps)
        for rank, one in enumerate(order):
            id_ = kit.next_id("pla", "placement_applications")
            sent = at(drive.opens + timedelta(rng.randint(0, span)), rng.randint(10, 17), rng.randint(0, 59))
            passed = sum(rank < count for count in left[:done])
            out = passed < done
            state = ("not_selected" if out else "selected" if done == 3 else "in_rounds" if done
                     else "shortlisted" if closes < kit.today else "applied")  # fmt: skip
            if not done and rng.random() < 0.02:
                state = "withdrawn"
            changed = at(drive.steps[min(passed, done - 1)], 18) if done else sent
            officer = self.officer(changed.date())
            kit.add("placement_applications", id=id_, drive_id=drive.id, learner_id=one.id,
                    resume_file_id=self.resume(one, sent.date()), current_round=min(3, passed + (0 if out else done < 3
                    and closes < kit.today)), status=state, created_at=sent, updated_at=max(sent, changed),
                    decided_by_staff_profile_id=officer if state in ("not_selected", "selected", "in_rounds",
                    "shortlisted") else None)  # fmt: skip
            if state == "selected":
                self.offer(drive, one, id_)
        self.matches(drive, [one for one in keen[:: max(1, len(keen) // 6)]])

    def offer(self, drive: _Drive, one: Learner, application: str) -> None:
        kit, rng, company = self.kit, self.random, drive.company
        made = at(drive.steps[-1] + timedelta(1), 11)
        answer = made + timedelta(days=rng.randint(1, 6), hours=rng.randint(0, 6))
        waits = answer.date() >= kit.today
        if made.date() >= kit.today:
            return
        state = "offered" if waits else "declined" if rng.random() < 0.08 else "accepted"
        role = rng.choice(company.roles)
        low, high = company.pay
        kit.add("placement_offers", id=kit.next_id("plo", "placement_offers"), application_id=application, role=role,
                ctc_annual=rng.randrange(low, high + 1, 10) * THOUSAND, currency="INR",
                joining_on=date(made.year + (made.month > 5), 7, 1), offer_letter_file_id=None, status=state,
                responded_at=None if waits else answer, created_at=made)  # fmt: skip
        if state != "declined":
            self.hired[one.id] = (company.name, role)

    def matches(self, drive: _Drive, people: list[Learner]) -> None:
        """What the assistant suggests and the placement office shows, or not."""
        kit, rng = self.kit, self.random
        day = max(drive.opens - timedelta(2), kit.start)
        for one in people:
            if day >= kit.today:
                return
            average, waits = kit.average(one), drive.status == "open" and rng.random() < 0.5
            band = "strong" if average >= drive.company.needs + 12 else "possible"
            made = at(day, 9, rng.randint(0, 59))
            kit.add("job_matches", id=kit.next_id("jbm", "job_matches"), learner_id=one.id, drive_id=drive.id,
                    band=band, reasons=[f"Average above the {drive.company.needs} % asked for.",
                                        "Subjects of the course fit the role."],
                    decision="pending" if waits else "shown" if rng.random() < 0.85 else "dismissed",
                    decided_by_staff_profile_id=None if waits else self.officer(day),
                    decided_at=None if waits else made + timedelta(hours=5), created_at=made)  # fmt: skip

    def talks(self) -> None:
        kit, rng = self.kit, self.random
        for year in kit.years[1:]:
            people = [one for one, place in kit.here[year.index] if place.level.code in self.finals]
            days = [day for within, day in kit.days if within is year]
            for nth, one in enumerate([*rng.sample(people, min(len(people), kit.school.sized(45))),
                                       *(x for x in kit.focus if x in people)]):  # fmt: skip
                topic, notes, step = TOPICS[nth % len(TOPICS)]
                day = rng.choice(days)
                kit.add("guidance_sessions", id=kit.next_id("gds", "guidance_sessions"), learner_id=one.id,
                        counsellor_staff_profile_id=self.officer(day), at=at(day, 15, rng.choice((0, 20, 40))),
                        topic=topic, notes=notes, next_step=step)  # fmt: skip
        with_resume = [one for one in kit.community.learners if one.id in self.resumes]
        first = [one for one in with_resume if one in kit.focus]
        for one in [*first, *rng.sample(with_resume, min(len(with_resume), kit.school.sized(25)))]:
            chosen = rng.sample(ADVICE, 2)
            kit.add("resume_reviews", id=kit.next_id("rrv", "resume_reviews"), learner_id=one.id, application_id=None,
                    suggestions=[{"section": section, "suggestion": text} for section, text in chosen],
                    reasons=["Short and exact entries are read first."],
                    created_at=at(kit.back(rng.randint(2, 60)), 17))  # fmt: skip

    def tables(self) -> Tables:
        return self.kit.tables(
            "recruiters", "placement_drives", "placement_files", "placement_applications", "placement_offers",
            "guidance_sessions", "resume_reviews", "job_matches",
        )  # fmt: skip
