"""Goals, visits to lessons, yearly reviews, courses and certificates of the staff (M50, NEX-910)."""

import random
from collections import defaultdict
from datetime import date, datetime, timedelta

from nexus.demo.attendance import at, since
from nexus.demo.calendar import AcademicYear, add_years
from nexus.demo.institutions import Institution
from nexus.demo.people import Community, Staff
from nexus.demo.structure import Row, Tables, group_id

VISITS_A_YEAR = 0.9
RATINGS = ((5, 12), (4, 45), (3, 36), (2, 7))
#: How far the reviews of this year are: the self review is due soon.
NOW = (("not_started", 62), ("self_review", 16), ("manager_review", 17), ("completed", 5))
DONE_GOALS = (("achieved", 62), ("partly_achieved", 25), ("not_achieved", 8), ("dropped", 5))


def _pick(rng: random.Random, choices: tuple[tuple[object, int], ...]) -> object:
    return rng.choices([one for one, _ in choices], [weight for _, weight in choices])[0]


class _Appraisal:
    def __init__(self, school: Institution, years: tuple[AcademicYear, ...], community: Community, today: date) -> None:
        self.school, self.years, self.community, self.today = school, years, community, today
        self.plan, self.heads = school.staff_plan, community.staff[:2]
        self.random = random.Random(f"{school.key}:appraisal")  # noqa: S311
        self.rows: dict[str, list[Row]] = defaultdict(list)
        for year in years:
            self.year(year)
        self.visits()
        self.courses()

    def add(self, table: str, id_: str, created: datetime, updated: datetime | None, **values: object) -> None:
        stamps = {"created_at": created, "updated_at": updated or created}
        self.rows[table].append({"id": id_, "tenant_id": self.school.tenant_id, **values, **stamps})

    def year(self, year: AcademicYear) -> None:
        rng, short, now = self.random, self.school.short, year is self.years[-1]
        cycle = f"apc-{short}-{year.starts_on.year}"
        self_due, head_due = year.terms[1].ends_on, year.terms[2].starts_on + timedelta(45)
        opened, closed = at(year.starts_on, 9, 0), at(year.ends_on, 16, 0)
        self.add(
            "appraisal_cycles",
            cycle,
            opened,
            opened if now else closed,
            institution_id=self.school.institution_id,
            name=f"Staff review {year.label}",
            starts_on=year.starts_on,
            ends_on=year.ends_on,
            self_review_due_on=self_due,
            manager_review_due_on=head_due,
            status="open" if now else "closed",
        )
        for member in self.community.everyone:
            # The principal is reviewed by the board, outside this list.
            if member is self.heads[0] or member.started_on > self_due or not member.is_here(min(self_due, self.today)):
                continue
            employment = member.id.replace("rp-", "emp-", 1)
            goals = self.plan.teacher_goals if member.job.teaching else self.plan.other_goals
            for n, title in enumerate(rng.sample(goals, 2), 1):
                self.add(
                    "staff_goals",
                    f"gol-{year.starts_on.year}-{member.id.removeprefix('rp-')}-{n}",
                    opened + timedelta(20),
                    opened + timedelta(24) if now else closed,
                    staff_employment_id=employment,
                    appraisal_cycle_id=cycle,
                    title=title,
                    due_on=year.terms[n].ends_on,
                    status=("draft" if rng.random() < 0.08 else "agreed") if now else _pick(rng, DONE_GOALS),
                )
            self.review(member, cycle, employment, at(self_due, 18, 0), at(head_due, 15, 0), opened, now)

    def review(
        self, member: Staff, cycle: str, employment: str, wrote: datetime, met: datetime, opened: datetime, now: bool
    ) -> None:
        rng = self.random
        status = str(_pick(rng, NOW)) if now else "signed_off"
        if now:
            wrote, met = at(self.today - timedelta(rng.randint(3, 12)), 18, 0), at(self.today - timedelta(1), 15, 0)
        else:
            wrote, met = wrote - timedelta(rng.randint(0, 14)), met - timedelta(rng.randint(0, 20))
        done, written = status in ("completed", "signed_off"), status != "not_started"
        rating = _pick(rng, RATINGS)
        assert isinstance(rating, int)
        self.add(
            "appraisal_reviews",
            f"{cycle.replace('apc-', 'apr-', 1)}-{member.id.rsplit('-', 1)[-1]}",
            opened,
            met + timedelta(2) if status == "signed_off" else met if done else wrote if written else opened,
            appraisal_cycle_id=cycle,
            staff_employment_id=employment,
            reviewer_staff_profile_id=self.heads[0].id,
            self_comments=rng.choice(self.plan.self_reviews) if written else None,
            manager_comments=rng.choice(self.plan.reviews[rating]) if done else None,
            overall_rating=rating if done else None,
            status=status,
            completed_at=met if done else None,
            signed_off_at=met + timedelta(2) if status == "signed_off" else None,
        )

    def visits(self) -> None:
        """The two heads visit lessons; a few notes of the last days are not shared yet."""
        rng, start = self.random, since(self.years, self.today)
        made: list[tuple[date, Staff, AcademicYear]] = []
        for year in self.years:
            days = [day for day in year.school_days(self.today - timedelta(1)) if day >= start]
            for member in self.community.everyone:
                taught = self.community.teaching.of(year.index, member.id)
                if taught and rng.random() < VISITS_A_YEAR * len(days) / 270:
                    made.append((rng.choice(days), member, year))
        made.sort(key=lambda one: (one[0], one[1].id))
        for number, (day, member, year) in enumerate(made, 1):
            lesson = rng.choice(self.community.teaching.of(year.index, member.id))
            scores = [rng.choices((4, 3, 2, 1), (30, 48, 19, 3))[0] for _ in self.plan.criteria]
            average = sum(scores) / len(scores)
            text = rng.choice(next(texts for low, texts in self.plan.observed if average >= low))
            seen = at(day, rng.randint(9, 14), rng.choice((0, 45)))
            shared, read = seen + timedelta(1), seen + timedelta(3)
            status = "draft" if (self.today - day).days < 4 else "shared" if rng.random() < 0.08 else "acknowledged"
            self.add(
                "staff_observations",
                f"obs-{self.school.short}-{number:04d}",
                seen + timedelta(hours=2),
                {"draft": None, "shared": shared, "acknowledged": read}[status],
                observed_staff_profile_id=member.id,
                observer_staff_profile_id=self.heads[number % 2].id,
                class_group_id=group_id(self.school, year, lesson.level.code, lesson.section),
                observed_at=seen,
                focus=rng.choice(self.plan.focus),
                ratings=[{"criterion": c, "score": s} for c, s in zip(self.plan.criteria, scores, strict=True)],
                comments=text,
                status=status,
                shared_at=None if status == "draft" else shared,
                acknowledged_at=read if status == "acknowledged" else None,
            )

    def courses(self) -> None:
        rng = self.random
        for number, one in enumerate(self.plan.courses, 1):
            first = self.years[one.year].starts_on + timedelta(one.day)
            last = first + timedelta(one.hours // 8 if one.mode == "in_person" else 14)
            id_ = f"pdc-{self.school.short}-{number:02d}"
            self.add(
                "pd_courses",
                id_,
                at(first - timedelta(30), 11, 0),
                None,
                title=one.title,
                provider=one.provider,
                mode=one.mode,
                hours=one.hours,
                starts_on=first,
                ends_on=last,
            )
            for member in self.community.everyone:
                if member.job.code not in one.jobs or not member.is_here(last) or last > self.today:
                    continue
                if rng.random() < one.share:
                    self.add(
                        "staff_certifications",
                        f"crt-{id_.rsplit('-', 1)[-1]}-{member.id.removeprefix('rp-')}",
                        at(last, 16, 0),
                        None,
                        staff_profile_id=member.id,
                        name=one.title,
                        issuer=one.provider,
                        issued_on=last,
                        expires_on=add_years(last, one.good_for) if one.good_for else None,
                        pd_course_id=id_,
                        certificate_file_id=None,
                    )


def tables(school: Institution, years: tuple[AcademicYear, ...], community: Community, today: date) -> Tables:
    made = _Appraisal(school, years, community, today)
    names = ("appraisal_cycles", "staff_goals", "staff_observations", "appraisal_reviews")
    return [(name, made.rows[name]) for name in (*names, "pd_courses", "staff_certifications")]
