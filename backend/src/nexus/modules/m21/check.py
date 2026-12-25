"""What still stops an exam from being final (NEX-812, D321), as `m21Check.ts`.

Approved extra time (M38) makes a learner finish later. It counts against the learner's next paper and against the room.
Only the latest end per paper leaves this module, never who has extra time.
"""

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import select

from nexus.core.permissions import Authorized
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m15.models import SubjectOffering
from nexus.modules.m16.models import Room
from nexus.modules.m21.models import Exam, ExamPaper, SeatAssignment
from nexus.modules.m21.schemas import ExamCheckOut, PaperCheckOut, Problem
from nexus.modules.m38.models import SupportAccommodation, SupportPlan

LAST_MINUTE = 24 * 60 - 1


def minutes(time: str) -> int:
    return int(time[:2]) * 60 + int(time[3:])


@dataclass(frozen=True)
class Sitting:
    paper: ExamPaper
    #: Learner → minute of the day at which that learner finishes.
    ends: dict[str, int]

    @property
    def start(self) -> int:
        return minutes(self.paper.start)

    @property
    def end(self) -> int:
        """The room is needed until the last learner finishes."""
        return max([minutes(self.paper.end), *self.ends.values()])


async def _sittings(auth: Authorized, papers: Sequence[ExamPaper]) -> list[Sitting]:
    db = auth.ctx.db
    groups = {
        row.id: row.class_group_id
        for row in await db.execute(
            select(SubjectOffering.id, SubjectOffering.class_group_id).where(
                SubjectOffering.id.in_({paper.subject_offering_id for paper in papers})
            )
        )
    }
    placements = defaultdict(list)
    for row in await db.execute(
        select(Enrolment.class_group_id, Enrolment.learner_id, Enrolment.effective_from, Enrolment.effective_to).where(
            Enrolment.class_group_id.in_(set(groups.values())), Enrolment.learner_id.in_(select(Learner.id))
        )
    ):
        placements[row.class_group_id].append(row)
    extra = defaultdict(list)
    learner_ids = {row.learner_id for rows in placements.values() for row in rows}
    for item in await db.execute(
        select(
            SupportPlan.learner_id,
            SupportAccommodation.extra_time_percent,
            SupportAccommodation.start_on,
            SupportAccommodation.end_on,
        )
        .join(SupportPlan, SupportPlan.id == SupportAccommodation.plan_id)
        .where(
            SupportPlan.learner_id.in_(learner_ids),
            SupportPlan.status.in_(("active", "under_review")),
            SupportAccommodation.active,
            SupportAccommodation.category == "extra_time",
            SupportAccommodation.applies_to.in_(("exams", "all")),
        )
    ):
        extra[item.learner_id].append(item)

    def finish(paper: ExamPaper, learner_id: str) -> int:
        percent = max(
            (
                item.extra_time_percent
                for item in extra[learner_id]
                if item.start_on <= paper.date and (item.end_on is None or item.end_on >= paper.date)
            ),
            default=0,
        )
        start, end = minutes(paper.start), minutes(paper.end)
        # Rounded up to a whole minute.
        return min(LAST_MINUTE, end + -(-(end - start) * percent // 100))

    return [
        Sitting(
            paper,
            {
                row.learner_id: finish(paper, row.learner_id)
                for row in placements[groups[paper.subject_offering_id]]
                if row.effective_from <= paper.date and (row.effective_to is None or row.effective_to >= paper.date)
            },
        )
        for paper in papers
    ]


async def check_exam(auth: Authorized, exam: Exam) -> ExamCheckOut:
    db = auth.ctx.db
    own = list(
        await db.scalars(
            select(ExamPaper).where(ExamPaper.exam_id == exam.id).order_by(ExamPaper.list_order, ExamPaper.id)
        )
    )
    others = list(
        await db.scalars(
            select(ExamPaper)
            .join(Exam, Exam.id == ExamPaper.exam_id)
            .where(
                Exam.institution_id == exam.institution_id,
                ExamPaper.exam_id != exam.id,
                ExamPaper.date.in_({paper.date for paper in own}),
            )
        )
    )
    sittings = await _sittings(auth, [*own, *others])
    room_ids = {room_id for paper in own for room_id in paper.room_ids}
    active = set(await db.scalars(select(Room.id).where(Room.id.in_(room_ids), Room.active)))
    seats = defaultdict(set)
    for row in await db.execute(
        select(SeatAssignment.exam_paper_id, SeatAssignment.learner_id).where(
            SeatAssignment.exam_paper_id.in_([paper.id for paper in own])
        )
    ):
        seats[row.exam_paper_id].add(row.learner_id)

    def problems(sitting: Sitting) -> list[Problem]:
        paper = sitting.paper
        found: list[Problem] = []
        if not paper.room_ids or not active.issuperset(paper.room_ids):
            found.append("rooms")
        if not sitting.ends or seats[paper.id] != set(sitting.ends):
            found.append("seats")
        same_day = [s for s in sittings if s.paper.id != paper.id and s.paper.date == paper.date]
        if any(
            set(s.paper.room_ids) & set(paper.room_ids) and s.start < sitting.end and sitting.start < s.end
            for s in same_day
        ):
            found.append("roomClash")
        if any(
            s.start < sitting.ends[learner] and sitting.start < s.ends[learner]
            for s in same_day
            for learner in s.ends.keys() & sitting.ends.keys()
        ):
            found.append("learnerClash")
        return found

    def late_end(sitting: Sitting) -> str | None:
        end = sitting.end
        return None if end == minutes(sitting.paper.end) else f"{end // 60:02}:{end % 60:02}"

    return ExamCheckOut(
        papers=[
            PaperCheckOut(exam_paper_id=s.paper.id, late_end=late_end(s), problems=problems(s))
            for s in sittings[: len(own)]
        ]
    )
