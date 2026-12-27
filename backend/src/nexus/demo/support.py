"""Extra help (M38), use of the courses, warnings and what is done (M46), lessons on the screen (M36), NEX-912."""

from datetime import timedelta

from nexus.demo.attendance import at
from nexus.demo.kit import Kit, unique
from nexus.demo.people import Learner, Place
from nexus.demo.rows import learner_profile
from nexus.demo.structure import Tables
from nexus.demo.syllabus import Course

#: Strengths, needs, area of the goal, goal, measure, arrangement, its words.
PLANS = (
    ("Speaks well and remembers stories.", "Reads slowly; needs more time for long texts.", "literacy",
     "Reads one page of the class reader aloud without help.", "Four pages in a row, checked every two weeks.",
     "extra_time", "A quarter more time in tests with long texts."),
    ("Good with patterns and drawing.", "Finds word problems in mathematics hard.", "numeracy",
     "Solves three word problems by drawing them first.", "Three out of four right in the weekly sheet.",
     "modified_materials", "Worksheets with fewer sums on a page."),
    ("Kind to others and careful with work.", "Sees the board badly from the back rows.", "independence",
     "Asks for large print when it is needed.", "Uses the large print in every lesson of a week.",
     "seating", "Sits in the first row, near the window."),
    ("Curious and full of ideas.", "Loses attention in long lessons.", "social_emotional",
     "Works on one task for fifteen minutes.", "Three tasks a week, noted by the class teacher.",
     "rest_breaks", "A short break after each half hour."),
)  # fmt: skip
NOTES = (
    "Went well; tried again without being asked.",
    "Needed help at the start, then went on alone.",
    "A slow day; we repeated last week.",
)
FACTORS = (
    ("attendance_drop", "Was away on more days than in the month before.", "M17"),
    ("missing_work", "Homework of the last two weeks is missing.", "M32"),
    ("low_scores", "Marks fell below the pass mark in two subjects.", "M20"),
)
HELP = (
    ("tutoring", "Two evening classes a week", "Mathematics and Science with the subject teachers, for six weeks."),
    ("family_contact", "Talk with the family", "Call the parents and agree on a fixed hour for homework."),
    ("meeting", "Weekly talk with the class teacher", "Ten minutes each Monday about the work of the week."),
)
PLANNED, ONLINE_FROM, WATCHED = 0.02, 14, 28


class Support:
    def __init__(self, kit: Kit, courses: list[Course]) -> None:
        self.kit, self.random = kit, kit.random("support")
        here = [(one, place) for one, place in kit.here[kit.years[-1].index] if one.status == "enrolled"]
        for nth, (learner, place) in enumerate(self.random.sample(here, max(4, round(len(here) * PLANNED)))):
            self.plan(nth, learner, place)
        for learner, place in here:
            self.use(learner, place)
        older = [(one, place) for one, place in here if place.level.age >= 10]
        for nth, (learner, place) in enumerate(self.random.sample(older, min(kit.school.sized(24), len(older)))):
            self.warn(nth, learner, place)
        for nth, course in enumerate(c for c in courses if c.taught.level.age >= ONLINE_FROM):
            self.lesson(nth, course)

    def plan(self, nth: int, learner: Learner, place: Place) -> None:
        kit, rng = self.kit, self.random
        strengths, needs, area, goal, measure, category, details = PLANS[nth % len(PLANS)]
        start = kit.back(rng.randint(40, 110))
        lead, teacher = kit.duty.first(kit.plan.counsellor, start).id, kit.teacher_of(kit.years[-1], place)
        key, made = learner.id.removeprefix("lrn-"), at(start, 11)
        plan = kit.add(
            "support_plans",
            id=f"spl-{key}",
            learner_id=learner.id,
            kind="ilp",
            status="active",
            start_on=start,
            review_on=kit.duty.workday(kit.today + timedelta(rng.randint(10, 60))),
            coordinator_staff_profile_id=lead,
            team_staff_profile_ids=[lead, teacher],
            guardian="agreed",
            guardian_responded_on=start,
            strengths=strengths,
            needs_summary=needs,
            created_at=made,
            updated_at=made,
        )
        goal = kit.add("support_goals", id=f"sgl-{key}", plan_id=plan, area=area, statement=goal, measure=measure,
                       target_date=kit.years[-1].ends_on, outcome_ids=[], source="manual", status="active",
                       approved_by_staff_profile_id=lead, approved_at=made)  # fmt: skip
        kit.add("support_accommodations", id=f"sac-{key}", plan_id=plan, category=category, details=details,
                applies_to="tests" if category == "extra_time" else "classroom",
                extra_time_percent=25 if category == "extra_time" else None, active=True, start_on=start)  # fmt: skip
        days = [day for _, day in kit.days if day > start][::7]
        for number, day in enumerate(days):
            kit.add(
                "support_sessions",
                id=f"sse-{key}-{number}",
                plan_id=plan,
                goal_id=goal,
                date=day,
                minutes=rng.choice((20, 30, 40)),
                delivered_by_staff_profile_id=lead,
                note=rng.choice(NOTES),
            )
        for number, day in enumerate(days[3::4]):
            kit.add("support_goal_progress", id=f"sgp-{key}-{number}", goal_id=goal, recorded_on=day,
                    rating="emerging" if number == 0 else "progressing", note=rng.choice(NOTES),
                    recorded_by_staff_profile_id=lead)  # fmt: skip

    def use(self, learner: Learner, place: Place) -> None:
        rng, end = self.random, self.kit.today - timedelta(1)
        active = rng.random() if place.level.age >= 10 else rng.random() / 3
        late = rng.choices((0, 1, 2), (7, 2, 1))[0]
        self.kit.add(
            "engagement_snapshots",
            id=f"eng-{learner.id.removeprefix('lrn-')}",
            learner_id=learner.id,
            period_start=end - timedelta(WATCHED - 1),
            period_end=end,
            logins=int(active * 20),
            active_minutes=int(active * 20) * rng.randint(8, 25),
            items_completed=int(active * 12),
            submissions_on_time=rng.randint(4, 8),
            submissions_late=late,
            submissions_missing=rng.choices((0, 1, 3), (8, 2, 1))[0],
            attendance_bps=rng.randint(8_600, 10_000),
            average_score_bps=rng.randint(4_500, 9_600),
            computed_at=at(self.kit.today, 2),
        )

    def warn(self, nth: int, learner: Learner, place: Place) -> None:
        """A third waits for somebody to look; for the others the class teacher has begun to help."""
        kit, rng, key = self.kit, self.random, learner.id.removeprefix("lrn-")
        teacher, computed = kit.teacher_of(kit.years[-1], place), at(kit.back(rng.randint(3, 15)), 5)
        waiting, high = nth % 3 == 0, nth % 4 == 0
        weights = (4_500, 2_500, 1_000) if high else (3_500, 1_500)
        parts = rng.sample(FACTORS, len(weights))
        seen = None if waiting else computed + timedelta(hours=7)
        score = kit.add(
            "risk_scores",
            id=f"rsk-{key}",
            learner_id=learner.id,
            ai_generated=True,
            tier="balanced",
            model_version="demo-1",
            score_bps=sum(weights),
            level="high" if high else "medium",
            factors=[
                {"code": code, "weightBps": weight, "detail": text, "sourceModule": module}
                for weight, (code, text, module) in zip(weights, parts, strict=True)
            ],
            computed_at=computed,
            valid_until=computed + timedelta(days=30),
            status="open" if waiting else "confirmed",
            reviewed_by_staff_profile_id=None if waiting else teacher,
            reviewed_at=seen,
            review_note=None if waiting else "Agreed; see the plan.",
        )
        if seen is None:
            return
        kind, title, text = HELP[nth % len(HELP)]
        done = nth % 6 == 1
        kit.add(
            "interventions",
            id=f"itv-{key}",
            learner_id=learner.id,
            risk_score_id=score,
            kind=kind,
            title=title,
            plan=text,
            owner_staff_profile_id=teacher,
            created_by_staff_profile_id=teacher,
            status="completed" if done else "in_progress",
            start_on=seen.date(),
            review_on=seen.date() + timedelta(21),
            outcome="Homework comes in on time again." if done else None,
            created_at=seen,
            updated_at=seen,
            request_keys=[],
        )

    def lesson(self, nth: int, course: Course) -> None:
        """Help before the exams, on the screen in the evening: some are over, one is to come."""
        kit, rng = self.kit, self.random
        over = nth % 3 != 0
        day = kit.back(nth % 25 + 2) if over else kit.duty.workday(kit.today + timedelta(1 + nth % 9))
        start, id_ = at(day, 18, 30), f"lvs-{course.key}"
        made = at(day - timedelta(4), 16)
        kit.add("live_sessions", id=id_, course_space_id=course.space,
                title=f"Questions before the exam: {kit.school.subjects[course.taught.lesson.subject].name}",
                scheduled_start=start, scheduled_end=start + timedelta(minutes=45),
                host_staff_profile_ids=[course.taught.teacher], recording_enabled=False, attendance_from_joins=False,
                provider="demo", external_meeting_id=f"demo-{course.key}", status="ended" if over else "scheduled",
                actual_start=start if over else None, actual_end=start + timedelta(minutes=44) if over else None,
                created_at=min(made, at(kit.back(1), 9)), updated_at=min(made, at(kit.back(1), 9)))  # fmt: skip
        if not over:
            return
        guests = unique(
            [x for x in kit.focus if x in course.learners], rng.sample(course.learners, len(course.learners) // 2)
        )
        people = [(course.taught.teacher, "host"), *((learner_profile(one), "participant") for one in guests)]
        for number, (profile, role) in enumerate(people):
            late = 0 if role == "host" else rng.randint(1, 9)
            stayed = 43 - late if role == "host" else rng.randint(20, 43 - late)
            kit.add(
                "live_joins",
                id=f"lvj-{course.key}-{number}",
                session_id=id_,
                profile_id=profile,
                role=role,
                joined_at=start + timedelta(minutes=late),
                left_at=start + timedelta(minutes=late + stayed),
                duration_seconds=stayed * 60,
            )

    def tables(self) -> Tables:
        return self.kit.tables("support_plans", "support_goals", "support_accommodations", "support_sessions",
                               "support_goal_progress", "engagement_snapshots", "risk_scores", "interventions",
                               "live_sessions", "live_joins")  # fmt: skip
