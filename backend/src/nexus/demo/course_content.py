"""What a course shows its learners (M30, M31, NEX-912): lessons and homework in order, who did what, and questions."""

from datetime import timedelta

from nexus.demo.attendance import at
from nexus.demo.homework import DUE
from nexus.demo.kit import Kit, stamp
from nexus.demo.rows import learner_profile
from nexus.demo.structure import Tables
from nexus.demo.syllabus import PARTS, Course, Syllabus

QUESTIONS = (
    ("Which topics come in the next test?", "Everything up to last week. See the list in the course."),
    ("I missed the class on Tuesday. What should I read?", "Read the lesson in this course and do the first exercise."),
    ("Can I hand in the homework on paper?", "Yes, bring it to the first lesson of the day."),
)
OPENED = 0.55


class CourseContent:
    def __init__(self, kit: Kit, syllabus: Syllabus) -> None:
        self.kit, self.random, self.syllabus = kit, kit.random("content"), syllabus
        for course in syllabus.courses:
            self.content(course)

    def content(self, course: Course) -> None:
        kit, rng = self.kit, self.random
        key = course.taught.level.program, course.taught.lesson.subject
        lessons, outcomes = self.syllabus.lessons[key], self.syllabus.outcomes[key]
        items: list[str] = []
        for nth, title in enumerate(PARTS):
            chosen = lessons[nth :: len(PARTS)]
            if not chosen:
                continue
            module = kit.add(
                "course_modules",
                id=f"cmo-{course.key}-{nth + 1}",
                course_space_id=course.space,
                title=title,
                order=nth + 1,
                prerequisite_module_ids=[],
                outcome_ids=[outcomes[lessons.index(one)] for one in chosen],
            )
            parts = [("content", course.tasks[lessons.index(one)].title, one, "view") for one in chosen]
            if nth < len(DUE) - 2:
                parts.append(("assignment", "Homework", f"asg-{course.key}-{nth + 1}", "submit"))
            for order, (kind, name, ref, done) in enumerate(parts, 1):
                items.append(
                    kit.add(
                        "course_items",
                        id=f"cit-{course.key}-{nth + 1}-{order}",
                        module_id=module,
                        kind=kind,
                        title=name,
                        order=order,
                        ref_id=ref,
                        required=True,
                        completion=done,
                        published=True,
                    )
                )
        for learner in course.learners:
            if learner not in kit.focus and rng.random() > OPENED:
                continue
            count = rng.randint(1, len(items))
            opened = at(kit.today - timedelta(rng.randint(1, 20)), rng.randint(17, 20), rng.randint(0, 59))
            kit.add(
                "course_progress",
                course_space_id=course.space,
                learner_id=learner.id,
                completed_item_ids=items[:count],
                percent_bps=count * 10_000 // len(items),
                last_activity_at=opened,
            )
            id_ = f"cat-{course.key}-{learner.id.removeprefix('lrn-')}"
            seconds = rng.randint(180, 900)
            kit.add(
                "content_attempts",
                id=id_,
                content_item_id=lessons[0],
                learner_id=learner.id,
                registration=stamp(id_),
                status="completed",
                time_spent_seconds=seconds,
                started_at=opened - timedelta(seconds=seconds),
                finished_at=opened,
            )
        if course.taught.level.age >= 13:
            self.talk(course)

    def talk(self, course: Course) -> None:
        kit, rng = self.kit, self.random
        question, answer = QUESTIONS[len(kit.rows["discussion_threads"]) % len(QUESTIONS)]
        asked = at(kit.today - timedelta(rng.randint(2, 25)), 18, rng.randint(0, 59))
        learner = learner_profile(rng.choice(course.learners))
        id_ = f"dth-{course.key}"
        kit.add(
            "discussion_threads",
            id=id_,
            course_space_id=course.space,
            title=question,
            author_profile_id=learner,
            pinned=False,
            locked=False,
            post_count=2,
            last_post_at=asked + timedelta(hours=1),
            created_at=asked,
        )
        for nth, (who, text) in enumerate(((learner, question), (course.taught.teacher, answer))):
            kit.add("discussion_posts", id=f"dpo-{course.key}-{nth}", thread_id=id_, author_profile_id=who, body=text,
                    hidden=False, created_at=asked + timedelta(hours=nth))  # fmt: skip

    def tables(self) -> Tables:
        return self.kit.tables(
            "course_modules",
            "course_items",
            "course_progress",
            "content_attempts",
            "discussion_threads",
            "discussion_posts",
        )
