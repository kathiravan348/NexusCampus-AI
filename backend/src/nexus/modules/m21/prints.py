"""Hall tickets, seating charts and exam attendance sheets on paper or in Excel (NEX-812), as `m21Prints.ts`.

The caller reads exams and learners at the place of each class; papers of other classes are left out.
"""

from sqlalchemy import func, select

from nexus.core.permissions import Authorized
from nexus.modules.m01.places import in_places
from nexus.modules.m02.models import Person
from nexus.modules.m02.service import audit
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m15.models import ClassGroup, Subject, SubjectOffering
from nexus.modules.m15.writes import conflict
from nexus.modules.m16.models import Room
from nexus.modules.m17.service import active_staff
from nexus.modules.m21.models import Exam, ExamPaper, HallTicket, SeatAssignment
from nexus.modules.m21.schemas import ExamPrintIn, ExamPrintOut, PrintPaperOut, PrintRowOut, PrintSeatOut
from nexus.modules.m21.service import READ, found, not_found

NAMES = "m13.learner.read"
MAX_ROWS = 1000


async def exam_print(auth: Authorized, data: ExamPrintIn) -> ExamPrintOut:
    db = auth.ctx.db
    await active_staff(auth)
    exam = await found(auth, Exam, data.exam_id)
    query = (
        select(ExamPaper, Subject.name.label("subject"), ClassGroup.name.label("group"), SubjectOffering.class_group_id)
        .join(SubjectOffering, SubjectOffering.id == ExamPaper.subject_offering_id)
        .join(Subject, Subject.id == SubjectOffering.subject_id)
        .join(ClassGroup, ClassGroup.id == SubjectOffering.class_group_id)
        .where(ExamPaper.exam_id == exam.id)
        .where(*(in_places(auth, right, ClassGroup.institution_id, ClassGroup.campus_id) for right in (READ, NAMES)))
        .order_by(ExamPaper.date, ExamPaper.start, ExamPaper.id)
    )
    if data.exam_paper_id is not None:
        query = query.where(ExamPaper.id == data.exam_paper_id)
    papers = (await db.execute(query)).all()
    if not papers:
        raise not_found()

    seats = {
        (row.SeatAssignment.exam_paper_id, row.SeatAssignment.learner_id): row
        for row in await db.execute(
            select(SeatAssignment, Room.name.label("room"))
            .join(Room, Room.id == SeatAssignment.room_id)
            .where(SeatAssignment.exam_paper_id.in_([row.ExamPaper.id for row in papers]))
            .order_by(SeatAssignment.list_order)
        )
    }
    tickets = {
        row.learner_id: row.ticket_number
        for row in await db.scalars(
            select(HallTicket)
            .where(HallTicket.exam_id == exam.id, HallTicket.revoked.is_(False))
            .order_by(HallTicket.ticket_number)
        )
    }
    sits: dict[str, list[str]] = {}
    if data.kind == "tickets":
        placed = await db.execute(
            select(Enrolment).where(
                Enrolment.class_group_id.in_({row.class_group_id for row in papers}),
                Enrolment.learner_id.in_(list(tickets)),
            )
        )
        placements = list(placed.scalars())
        for row in papers:
            day = row.ExamPaper.date
            for place in placements:
                if (
                    place.class_group_id == row.class_group_id
                    and place.effective_from <= day
                    and (place.effective_to is None or place.effective_to >= day)
                    and row.ExamPaper.id not in sits.setdefault(place.learner_id, [])
                ):
                    sits[place.learner_id].append(row.ExamPaper.id)
        sits = {learner_id: sits[learner_id] for learner_id in tickets if sits.get(learner_id)}
    else:
        sits = {learner_id: [paper_id] for paper_id, learner_id in seats}
    if len(sits) > MAX_ROWS:
        raise conflict("examId", "Too much for one print")
    name = func.coalesce(Person.preferred_name, Person.legal_name).label("name")
    people = {
        row.id: row
        for row in await db.execute(
            select(Learner.id, Learner.learner_number, name)
            .join(Person, Person.id == Learner.person_id)
            .where(Learner.id.in_(list(sits)))
        )
    }

    def seat(paper_id: str, learner_id: str) -> PrintSeatOut:
        row = seats.get((paper_id, learner_id))
        return PrintSeatOut(
            exam_paper_id=paper_id,
            room_name=None if row is None else row.room,
            seat_label=None if row is None else row.SeatAssignment.seat_label,
        )

    done = "printed" if data.output == "print" else "exported"
    fields = ["kind", *(["examPaperId"] if data.exam_paper_id else [])]
    await audit(auth, f"m21.examPrint.{done}", "exam", exam.id, fields)
    return ExamPrintOut(
        exam_name=exam.name,
        papers=[
            PrintPaperOut(
                id=row.ExamPaper.id,
                subject_name=row.subject,
                class_name=row.group,
                date=row.ExamPaper.date,
                start=row.ExamPaper.start,
                end=row.ExamPaper.end,
            )
            for row in papers
        ],
        rows=[
            PrintRowOut(
                learner_id=learner_id,
                name=people[learner_id].name,
                learner_number=people[learner_id].learner_number,
                ticket_number=tickets.get(learner_id),
                seats=[seat(paper_id, learner_id) for paper_id in paper_ids],
            )
            for learner_id, paper_ids in sits.items()
        ],
    )
