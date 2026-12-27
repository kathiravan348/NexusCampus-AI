"""The exams as table rows: gradebook, timetable of the papers, seats and hall tickets (M20, M21, NEX-897)."""

import random
from collections import defaultdict
from collections.abc import Iterator, Mapping
from datetime import date, timedelta

from nexus.demo.attendance import at
from nexus.demo.exams import Exams, Held, Paper, on_roll
from nexus.demo.institutions import Institution
from nexus.demo.people import Community, Learner
from nexus.demo.structure import Row, year_id

#: Marks are in ten days after the last paper.
MARKED_AFTER = 10


def _teacher_days(day: date, today: date, rng: random.Random) -> date:
    return min(day + timedelta(rng.randint(2, 8)), today - timedelta(1))


def tables(school: Institution, community: Community, made: Exams, today: date) -> Iterator[tuple[str, list[Row]]]:
    classes = on_roll(community)
    rng, tenant = random.Random(f"{school.key}:exam-rows"), school.tenant_id  # noqa: S311
    first = at(made.held[0].year.starts_on, 9, 0)
    scheme = {
        "id": f"grs-{school.short}",
        "tenant_id": tenant,
        "institution_id": school.institution_id,
        "name": "Grades A1 to E",
        "kind": "letter",
        "bands": list(school.bands),
        "created_at": first,
        "updated_at": first,
    }
    yield "grading_schemes", [scheme]
    yield "assessments", [_assessment(school, one, today) for one in made.papers]
    yield (
        "mark_entries",
        [
            {
                "id": f"mrk-{one.assessment.removeprefix('asm-')}-{learner.rsplit('-', 1)[-1]}",
                "tenant_id": tenant,
                "assessment_id": one.assessment,
                "learner_id": learner,
                "marks": marks,
                "absent": marks is None,
                "entered_by_staff_profile_id": one.taught.teacher,
                "entered_at": entered,
            }
            for one in made.papers
            for entered in [at(_teacher_days(one.day, today, rng), rng.randint(16, 20), rng.randint(0, 59))]
            for learner, marks in made.marks.get(one.id, {}).items()
        ],
    )
    official = [one for one in made.held if one.exam.official]
    yield "exams", [_exam(school, one, today) for one in official]
    papers = [one for one in made.papers if one.held.exam.official]
    yield (
        "exam_papers",
        [
            {
                "id": one.id,
                "tenant_id": tenant,
                "exam_id": f"exm-{school.short}-{one.held.key}",
                "subject_offering_id": one.offering,
                "date": one.day,
                "start": one.held.exam.start,
                "end": one.held.exam.end,
                "room_ids": [_room(school, one)],
                "max_marks": one.held.exam.marks,
            }
            for one in papers
        ],
    )
    this_year = made.held[-1].year
    yield (
        "seat_assignments",
        [
            {
                "id": f"seat-{one.id.removeprefix('exp-')}-{n}",
                "tenant_id": tenant,
                "exam_paper_id": one.id,
                "learner_id": learner.id,
                "room_id": _room(school, one),
                "seat_label": f"A{n}",
            }
            for one in papers
            if one.held.year is this_year
            for n, learner in enumerate(classes[one.taught.year, one.taught.level.code, one.taught.section], 1)
        ],
    )
    yield "hall_tickets", _tickets(school, classes, official, today)
    yield "revaluation_requests", made.rechecks


def _room(school: Institution, one: Paper) -> str:
    return f"room-{school.short}-{one.taught.level.code}-{one.taught.section}".lower()


def _assessment(school: Institution, one: Paper, today: date) -> Row:
    exam = one.held.exam
    planned = min(at(one.held.days[0] - timedelta(21), 15, 0), at(today - timedelta(4), 15, 0))
    done = min(at(one.held.days[-1] + timedelta(MARKED_AFTER), 16, 0), at(today, 8, 0))
    return {
        "id": one.assessment,
        "tenant_id": school.tenant_id,
        "subject_offering_id": one.offering,
        "name": exam.name,
        "kind": "test",
        "max_marks": exam.marks,
        "weight_percent": exam.weight,
        "due_on": one.day,
        "status": one.status,
        "created_at": planned,
        "updated_at": done if one.status == "published" else planned,
    }


def _exam(school: Institution, one: Held, today: date) -> Row:
    past = one.days[-1] < today
    planned = at(one.days[0] - timedelta(28), 11, 0)
    return {
        "id": f"exm-{school.short}-{one.key}",
        "tenant_id": school.tenant_id,
        "institution_id": school.institution_id,
        "academic_year_id": year_id(school, one.year),
        "name": f"{one.exam.name} {one.year.label}",
        "starts_on": one.days[0],
        "ends_on": one.days[-1],
        "status": "published" if past else "scheduled",
        "created_at": planned if past else min(planned, at(today - timedelta(9), 11, 0)),
        "updated_at": at(one.days[-1] + timedelta(MARKED_AFTER), 16, 0) if past else at(today - timedelta(4), 12, 0),
    }


def _tickets(
    school: Institution,
    classes: Mapping[tuple[int, str, str], list[Learner]],
    official: list[Held],
    today: date,
) -> list[Row]:
    """For the exams of this year: the last one and the one to come, whose tickets are three days old."""
    rows: list[Row] = []
    numbers: dict[int, int] = defaultdict(int)
    examined = {level.code for level in school.levels if level.program in school.examined}
    for one in official:
        if one.year is not official[-1].year:
            continue
        issued = min(at(one.days[0] - timedelta(7), 10, 0), at(today - timedelta(3), 10, 0))
        for (year, level, _), learners in classes.items():
            if year != one.year.index or level not in examined:
                continue
            for learner in learners:
                numbers[issued.year] += 1
                rows.append(
                    {
                        "id": f"htk-{one.key}-{learner.id.removeprefix('lrn-')}",
                        "tenant_id": school.tenant_id,
                        "exam_id": f"exm-{school.short}-{one.key}",
                        "learner_id": learner.id,
                        "ticket_number": f"HT-{issued.year}-{numbers[issued.year]:05d}",
                        "issued_at": issued,
                        "revoked": False,
                    }
                )
    return rows
