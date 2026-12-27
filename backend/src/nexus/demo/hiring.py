"""Open posts, applicants, interviews, offers and the first weeks of new staff (M47, NEX-910)."""

import random
from collections import defaultdict
from datetime import date, datetime, timedelta

from nexus.demo.attendance import at
from nexus.demo.calendar import SUNDAY, add_years
from nexus.demo.institutions import Institution, Job
from nexus.demo.names import MEN, WOMEN, with_initial
from nexus.demo.people import Community, Staff, phone
from nexus.demo.structure import Row, Tables, position_id

#: Applicants are deleted a year after they applied.
KEPT_YEARS = 1
#: Phone numbers of applicants start far behind those of the people of the school.
PHONES_FROM = 500_000
CRITERIA = ("Knows the subject", "Speaks clearly", "Works with others")
#: Title, kind and days after the first day.
FIRST_WEEKS = (
    ("Collect certificates and proof of address", "document", 2),
    ("Open the account for the school software", "account", 1),
    ("Hand over the keys and the ID card", "equipment", 3),
    ("Walk through the campus and the fire exits", "induction", 5),
    ("Child protection course", "training", 45),
    ("Talk with the principal before the probation ends", "induction", 150),
)
NOTES = (
    "Calm and clear. The sample lesson was well planned.",
    "Knows the subject, but has not worked with this age before.",
    "Good references from the last school.",
)


def _workday(day: date) -> date:
    return day + timedelta(1) if day.weekday() == SUNDAY else day


class _Hiring:
    def __init__(self, school: Institution, community: Community, today: date) -> None:
        self.school, self.today = school, today
        self.head, self.deputy = community.staff[0], community.staff[1]
        self.random = random.Random(f"{school.key}:hiring")  # noqa: S311
        self.rows: dict[str, list[Row]] = defaultdict(list)

    def post(self, job: Job, title: str, text: str, published: date | None, status: str, expert: str = "") -> str:
        id_ = f"job-{self.school.short}-{len(self.rows['job_posts']) + 1:03d}"
        written = at((published or self.today) - timedelta(2), 15, 10)
        self.rows["job_posts"].append(
            {
                "id": id_,
                "tenant_id": self.school.tenant_id,
                "position_id": position_id(self.school, job, expert),
                "title": title,
                "description": text,
                "closes_on": (published or self.today) + timedelta(35),
                "status": status,
                "published_at": at(published, 10, 0) if published else None,
                "channels": [],
                "ai_drafted": False,
                "created_at": written,
                "updated_at": at(published, 10, 0) if published else written,
            }
        )
        return id_

    def apply(self, post: str, name: str, mail: str, when: datetime, stage: str, reason: str | None = None) -> str:
        number = len(self.rows["applicants"]) + 1
        id_ = f"apl-{self.school.short}-{number:04d}"
        self.rows["applicants"].append(
            {
                "id": id_,
                "tenant_id": self.school.tenant_id,
                "job_post_id": post,
                "full_name": name,
                "email": f"{mail}.{number}@applicants.test",
                "phone": phone(PHONES_FROM + number),
                "source": self.random.choices(("direct", "channel", "referral"), (6, 3, 3))[0],
                "stage": stage,
                "rejection_reason": reason,
                "cv": None,
                "retain_until": add_years(when.date(), KEPT_YEARS),
                "created_at": when,
                "updated_at": when + timedelta(days=0 if stage == "applied" else 3),
            }
        )
        return id_

    def interview(self, applicant: str, day: date, result: str | None) -> None:
        rng, panel = self.random, [self.head.id, self.deputy.id]
        best = {"hire": (4, 5), "hold": (3, 4), "reject": (1, 3)}
        scores = [
            {"criterion": criterion, "staffProfileId": who, "score": rng.randint(*best[result])}
            for criterion in CRITERIA
            for who in panel
            if result
        ]
        asked = at(day - timedelta(6), 12, 0)
        self.rows["interviews"].append(
            {
                "id": applicant.replace("apl-", "itv-", 1),
                "tenant_id": self.school.tenant_id,
                "applicant_id": applicant,
                "scheduled_at": at(_workday(day), rng.randint(10, 15), rng.choice((0, 30))),
                "duration_minutes": 45,
                "mode": "in_person",
                "panel_staff_profile_ids": panel,
                "status": "done" if result else "scheduled",
                "scores": scores,
                "recommendation": result,
                "notes": rng.choice(NOTES) if result else None,
                "created_at": asked,
                "updated_at": at(_workday(day), 17, 0) if result else asked,
            }
        )

    def offer(self, applicant: str, job: Job, starts: date, sent: datetime, status: str, expert: str = "") -> None:
        answered = sent + timedelta(days=3, hours=4) if status == "accepted" else None
        self.rows["offers"].append(
            {
                "id": applicant.replace("apl-", "ofr-", 1),
                "tenant_id": self.school.tenant_id,
                "applicant_id": applicant,
                "position_id": position_id(self.school, job, expert),
                "start_date": starts,
                "annual_salary": job.pay[0] * 12 * 100,
                "currency": "INR",
                "status": status,
                "sent_at": sent,
                "responded_at": answered,
                "created_at": sent - timedelta(hours=2),
                "updated_at": answered or sent,
            }
        )

    def filled(self, new: Staff) -> None:
        """How a post was filled. Of the others only the last year is kept."""
        published = new.started_on - timedelta(63)
        text = f"{new.job.title} at {self.school.name}, from {new.started_on:%B %Y}."
        post = self.post(new.job, new.job.title, text, published, "closed", new.expert)
        applied = published + timedelta(9)
        if add_years(applied, KEPT_YEARS) > self.today:
            who = self.apply(post, new.adult.shown, new.adult.name.latin.lower(), at(applied, 18, 20), "hired")
            self.interview(who, published + timedelta(30), "hire")
            self.offer(who, new.job, new.started_on, at(published + timedelta(33), 12, 0), "accepted", new.expert)
            for n in range(self.random.randint(3, 6)):
                turned_down = "position_filled" if n else "failed_interview"
                self.stranger(post, published + timedelta(12 + 3 * n), "rejected", turned_down)

    def stranger(self, post: str, day: date, stage: str, reason: str | None = None) -> str:
        rng = self.random
        name = rng.choice(rng.choice((MEN, WOMEN)))
        when = at(day, rng.randint(8, 20), rng.randint(0, 59))
        return self.apply(post, with_initial(name, rng.choice(MEN)), name.latin.lower(), when, stage, reason)

    def welcome(self, new: Staff) -> None:
        for number, (title, kind, days) in enumerate(FIRST_WEEKS, 1):
            due = new.started_on + timedelta(days)
            done = at(due - timedelta(1), 15, 30) if due <= self.today else None
            self.rows["onboarding_tasks"].append(
                {
                    "id": f"{new.id.replace('rp-', 'obt-', 1)}-{number}",
                    "tenant_id": self.school.tenant_id,
                    "staff_employment_id": new.id.replace("rp-", "emp-", 1),
                    "title": title,
                    "kind": kind,
                    "owner_staff_profile_id": (self.head if kind == "induction" else self.deputy).id,
                    "due_on": due,
                    "done_at": done,
                    "done_by_staff_profile_id": self.deputy.id if done else None,
                    "created_at": at(new.started_on - timedelta(3), 11, 0),
                }
            )

    def open(self) -> None:
        jobs = {job.code: job for job in self.school.jobs}
        stages = ("offer", "interview", "interview", "screening", "screening", "rejected", "applied")
        for one in self.school.staff_plan.vacancies:
            published = self.today - timedelta(7 * one.weeks) if one.weeks else None
            post = self.post(
                jobs[one.job], one.title, one.text, published, "published" if published else "draft", one.expert
            )
            for n in range(one.applicants if published else 0):
                # Interviews begin in the fourth week.
                stage = stages[min(n, 6)] if one.weeks > 3 else "screening" if n < 2 else "applied"
                day = (published or self.today) + timedelta(2 + n * (7 * one.weeks - 4) // one.applicants)
                who = self.stranger(post, day, stage, "not_qualified" if stage == "rejected" else None)
                if stage == "offer":
                    self.interview(who, self.today - timedelta(6), "hire")
                    self.offer(
                        who,
                        jobs[one.job],
                        self.today + timedelta(150),
                        at(self.today - timedelta(3), 12, 0),
                        "sent",
                        one.expert,
                    )
                elif stage == "interview":
                    self.interview(who, self.today + timedelta(2 + n), None)


def tables(school: Institution, community: Community, today: date) -> Tables:
    made = _Hiring(school, community, today)
    for new in sorted((s for s in community.staff if s.id in community.before), key=lambda s: (s.started_on, s.id)):
        made.filled(new)
        made.welcome(new)
    made.open()
    names = ("job_posts", "applicants", "interviews", "offers", "onboarding_tasks")
    return [(name, made.rows[name]) for name in names]
