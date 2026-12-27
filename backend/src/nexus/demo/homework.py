"""Course spaces of this year and the homework of the last weeks (M30, M32, NEX-897)."""

import random
import uuid
from datetime import date, datetime, timedelta

from nexus.demo.attendance import at
from nexus.demo.calendar import AcademicYear
from nexus.demo.exams import examined, on_roll
from nexus.demo.institutions import Institution
from nexus.demo.people import Community, Learner
from nexus.demo.structure import Row, Tables, group_id, offering_id, year_id
from nexus.demo.teaching import Taught

#: One piece of work a fortnight in each subject: days from today to the day it is due.
DUE = (-41, -27, -13, -2, 2)
#: Marked and given back this long after it was due.
MARKED_AFTER = timedelta(5)
MARKS = 10
HANDED_IN = 0.93
LATE = 0.06


class _Homework:
    def __init__(self, school: Institution, year: AcademicYear, community: Community, today: date) -> None:
        self.school, self.year, self.today = school, year, today
        self.classes = on_roll(community)
        self.examined = examined(school, community)
        self.random = random.Random(f"{school.key}:homework")  # noqa: S311
        self.spaces: list[Row] = []
        self.assignments: list[Row] = []
        self.submissions: list[Row] = []
        self.feedback: list[Row] = []

    def _school_day(self, day: date) -> date:
        while not self.year.is_school_day(day):
            day += timedelta(1)
        return day

    def space(self, one: Taught, turn: int) -> None:
        key = offering_id(self.school, self.year, one).removeprefix("off-")
        opened = at(self.year.starts_on, 9, 0)
        self.spaces.append(
            {
                "id": f"csp-{key}",
                "tenant_id": self.school.tenant_id,
                "institution_id": self.school.institution_id,
                "kind": "class",
                "subject_offering_id": f"off-{key}",
                "code": f"{one.level.code}-{one.section}-{one.lesson.subject}",
                "title": f"{self.school.subjects[one.lesson.subject].name}, {one.level.title(one.section)}",
                "summary": None,
                "academic_year_id": year_id(self.school, self.year),
                "staff_profile_ids": [one.teacher],
                "class_group_ids": [group_id(self.school, self.year, one.level.code, one.section)],
                "status": "published",
                "starts_on": self.year.starts_on,
                "ends_on": self.year.ends_on,
                "self_enrol": False,
                "created_at": opened,
                "updated_at": opened,
            }
        )
        subject = one.lesson.subject
        tasks = self.school.homework.get(f"{one.level.program}:{subject}") or self.school.homework[subject]
        # The subjects of a class take turns, so not everything is due on the same day.
        for n, days in enumerate(DUE):
            due = self._school_day(self.today + timedelta(days + turn % 5 - (3 if days < 0 else 0)))
            task = tasks[(n + turn) % len(tasks)]
            set_on = at(min(due - timedelta(7), self.today - timedelta(2)), 15, 30)
            due_at = at(due, 20, 0)
            late_until = due_at + timedelta(3)
            id_ = f"asg-{key}-{n + 1}"
            self.assignments.append(
                {
                    "id": id_,
                    "tenant_id": self.school.tenant_id,
                    "course_space_id": f"csp-{key}",
                    "title": task.title,
                    "instructions": task.text,
                    "outcome_ids": [],
                    "max_marks": MARKS,
                    "submission_kinds": ["text", "photo"],
                    "open_at": set_on,
                    "due_at": due_at,
                    "late_until": late_until,
                    "group_work": False,
                    "originality_check": False,
                    "status": "closed" if late_until < at(self.today, 0, 0) else "published",
                    "created_by_staff_profile_id": one.teacher,
                    "created_at": set_on,
                    "updated_at": set_on,
                }
            )
            for learner in self.classes[one.year, one.level.code, one.section]:
                self.hand_in(id_, one.teacher, learner, set_on, due_at)

    def hand_in(self, assignment: str, teacher: str, learner: Learner, set_on: datetime, due_at: datetime) -> None:
        rng = self.random
        if rng.random() > HANDED_IN:
            return
        late = rng.random() < LATE
        if late:
            sent = due_at + timedelta(hours=rng.randint(1, 60))
        else:
            sent = at(due_at.date() - timedelta(rng.randint(0, 4)), rng.randint(17, 19), rng.randint(0, 59))
        if sent >= at(self.today, 0, 0) or sent <= set_on:
            return
        marked = due_at + MARKED_AFTER
        done = marked < at(self.today, 0, 0)
        id_ = f"sbm-{assignment.removeprefix('asg-')}-{learner.id.rsplit('-', 1)[-1]}"
        self.submissions.append(
            {
                "id": id_,
                "tenant_id": self.school.tenant_id,
                "assignment_id": assignment,
                "learner_id": learner.id,
                "group_learner_ids": [],
                "attempt": 1,
                "status": "returned" if done else "late" if late else "submitted",
                "text": rng.choice(self.school.answers),
                "files": [],
                "submitted_at": sent,
                "client_id": str(uuid.UUID(int=rng.getrandbits(128), version=4)),
                "created_at": sent,
                "updated_at": marked if done else sent,
            }
        )
        if done:
            marks = min(MARKS, max(2, round(rng.gauss(7.4, 1.7))))
            words = next(words for lowest, words in self.school.comments if marks >= lowest)
            self.feedback.append(
                {
                    "id": f"sfb-{id_.removeprefix('sbm-')}",
                    "tenant_id": self.school.tenant_id,
                    "submission_id": id_,
                    "marks": marks,
                    "comment": rng.choice(words),
                    "marked_by_staff_profile_id": teacher,
                    "marked_at": marked,
                    "released_at": marked,
                }
            )


def tables(school: Institution, year: AcademicYear, community: Community, today: date) -> Tables:
    made = _Homework(school, year, community, today)
    for (index, _, _), lessons in made.examined.items():
        if index == year.index:
            for turn, one in enumerate(lessons):
                made.space(one, turn)
    made.submissions.sort(key=lambda row: (row["submitted_at"], row["id"]))
    return [
        ("course_spaces", made.spaces),
        ("assignments", sorted(made.assignments, key=lambda row: (row["open_at"], row["id"]))),
        ("assignment_submissions", made.submissions),
        ("submission_feedback", made.feedback),
    ]
