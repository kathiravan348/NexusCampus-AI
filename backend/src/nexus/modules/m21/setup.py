"""Exams, their papers and steps, and hall tickets (NEX-812), as `m21Setup.ts`.

Everything needs `m21.exams.manage` for the whole institution of the exam; elsewhere it is not found.
"""

from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy import delete, func, insert, select

from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import AcademicCalendar
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.service import audit
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m15.models import ClassGroup, SubjectOffering
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict
from nexus.modules.m16.models import Room
from nexus.modules.m17.service import active_staff
from nexus.modules.m21.check import check_exam
from nexus.modules.m21.models import Exam, ExamPaper, HallTicket, RevaluationRequest, SeatAssignment
from nexus.modules.m21.schemas import (
    ExamCheckOut,
    ExamIn,
    ExamOut,
    ExamPaperIn,
    ExamPaperOut,
    ExamStatusIn,
    HallTicketIn,
    HallTicketOut,
    TicketsIssuedOut,
)
from nexus.modules.m21.service import MANAGE, found, lock, not_found, stored

STEPS: dict[str, tuple[str, ...]] = {
    "planned": ("scheduled",),
    "scheduled": ("planned", "running"),
    "running": ("scheduled", "results_pending"),
    "results_pending": ("running", "published"),
    "published": ("results_pending",),
}


async def _exam(auth: Authorized, exam_id: str) -> Exam:
    """The exam, locked against other changes, when the caller manages its institution."""
    await active_staff(auth)
    await lock(auth, exam_id)
    exam = await found(auth, Exam, exam_id)
    if not await allowed_at(auth, MANAGE, exam.institution_id, None):
        raise not_found()
    return exam


def _planned(exam: Exam) -> None:
    if exam.status != "planned":
        raise conflict("status", "The exam is not planned any more")


async def save_exam(auth: Authorized, data: ExamIn, exam_id: str | None = None) -> ExamOut:
    db, now = auth.ctx.db, datetime.now(UTC)
    row = None if exam_id is None else await _exam(auth, exam_id)
    if row is None:
        await active_staff(auth)
        if not await allowed_at(auth, MANAGE, data.institution_id, None):
            raise invalid("institutionId", "Institution does not belong to your place")
    else:
        if row.institution_id != data.institution_id:
            raise invalid("institutionId", "It stays in its institution")
        if row.academic_year_id != data.academic_year_id:
            raise invalid("academicYearId", "It stays in its academic year")
        _planned(row)
    year = await db.get(AcademicCalendar, data.academic_year_id)
    if year is None or year.institution_id != data.institution_id:
        raise invalid("academicYearId", "Academic year does not belong to this institution")
    if data.starts_on < year.starts_on:
        raise invalid("startsOn", "Before the academic year")
    if data.ends_on > year.ends_on:
        raise invalid("endsOn", "After the academic year")
    await lock(auth, data.academic_year_id)
    taken = select(Exam.id).where(
        Exam.academic_year_id == data.academic_year_id, func.lower(Exam.name) == data.name.lower()
    )
    if row is not None:
        taken = taken.where(Exam.id != row.id)
    if await db.scalar(taken.limit(1)) is not None:
        raise conflict("name", "This name already exists in the academic year")
    if row is None:
        row = Exam(id=new_id("exm"), tenant_id=auth.ctx.tenant.tenant_id, status="planned", created_at=now)
        row.institution_id, row.academic_year_id = data.institution_id, data.academic_year_id
        db.add(row)
    else:
        first, last = (
            await db.execute(
                select(func.min(ExamPaper.date), func.max(ExamPaper.date)).where(ExamPaper.exam_id == row.id)
            )
        ).one()
        if first is not None and first < data.starts_on:
            raise conflict("startsOn", "A paper is earlier")
        if last is not None and last > data.ends_on:
            raise conflict("endsOn", "A paper is later")
    row.name, row.starts_on, row.ends_on, row.updated_at = data.name, data.starts_on, data.ends_on, now
    await db.flush()
    action = "created" if exam_id is None else "updated"
    await audit(auth, f"m21.exam.{action}", "exam", row.id, ["name", "startsOn", "endsOn"])
    return stored(ExamOut, row)


async def move(auth: Authorized, exam_id: str, data: ExamStatusIn) -> ExamOut:
    exam = await _exam(auth, exam_id)
    if data.status not in STEPS[exam.status]:
        raise conflict("status", "This step is not possible now")
    if exam.status == "planned":
        papers = (await check_exam(auth, exam)).papers
        if not papers or any(paper.problems for paper in papers):
            raise conflict("papers", "The exam is not ready")
    exam.status, exam.updated_at = data.status, datetime.now(UTC)
    await auth.ctx.db.flush()
    await audit(auth, "m21.exam.moved", "exam", exam.id, ["status"])
    return stored(ExamOut, exam)


async def check(auth: Authorized, exam_id: str) -> ExamCheckOut:
    exam = await found(auth, Exam, exam_id)
    if not await allowed_at(auth, MANAGE, exam.institution_id, None):
        raise not_found()
    return await check_exam(auth, exam)


async def _paper(auth: Authorized, paper_id: str) -> tuple[Exam, ExamPaper]:
    paper = await found(auth, ExamPaper, paper_id)
    exam = await _exam(auth, paper.exam_id)
    await auth.ctx.db.refresh(paper)
    _planned(exam)
    asked = select(RevaluationRequest.id).where(RevaluationRequest.exam_paper_id == paper.id).limit(1)
    if await auth.ctx.db.scalar(asked):
        raise conflict("revaluation", "The paper has re-evaluation requests")
    return exam, paper


async def save_paper(
    auth: Authorized, data: ExamPaperIn, *, exam_id: str | None = None, paper_id: str | None = None
) -> ExamPaperOut:
    db = auth.ctx.db
    row: ExamPaper | None = None
    if paper_id is not None:
        exam, row = await _paper(auth, paper_id)
    else:
        exam = await _exam(auth, exam_id or "")
        _planned(exam)
    if not exam.starts_on <= data.date <= exam.ends_on:
        raise invalid("date", "Not a day of the exam")
    group = await db.scalar(
        select(ClassGroup)
        .join(SubjectOffering, SubjectOffering.class_group_id == ClassGroup.id)
        .where(SubjectOffering.id == data.subject_offering_id)
    )
    if group is None or group.institution_id != exam.institution_id or group.academic_year_id != exam.academic_year_id:
        raise invalid("subjectOfferingId", "Choose a subject of a class in this academic year")
    rooms = await db.scalar(
        select(func.count())
        .select_from(Room)
        .where(Room.id.in_(data.room_ids), Room.institution_id == exam.institution_id, Room.active)
    )
    if rooms != len(data.room_ids):
        raise invalid("roomIds", "Choose active rooms of the institution")
    same = select(ExamPaper.id).where(
        ExamPaper.exam_id == exam.id, ExamPaper.subject_offering_id == data.subject_offering_id
    )
    if row is not None:
        same = same.where(ExamPaper.id != row.id)
    if await db.scalar(same.limit(1)) is not None:
        raise conflict("subjectOfferingId", "This subject has a paper in the exam already")
    action = "created" if row is None else "updated"
    if row is None:
        row = ExamPaper(id=new_id("exp"), tenant_id=auth.ctx.tenant.tenant_id, exam_id=exam.id)
        db.add(row)
    else:
        # Seats belong to the old rooms, class and day.
        await db.execute(delete(SeatAssignment).where(SeatAssignment.exam_paper_id == row.id))
    row.subject_offering_id, row.date, row.start, row.end = data.subject_offering_id, data.date, data.start, data.end
    row.room_ids, row.max_marks = data.room_ids, Decimal(str(data.max_marks))
    await db.flush()
    await audit(auth, f"m21.examPaper.{action}", "examPaper", row.id, list(data.model_dump(by_alias=True)))
    return stored(ExamPaperOut, row)


async def remove_paper(auth: Authorized, paper_id: str) -> ExamPaperOut:
    db = auth.ctx.db
    _, paper = await _paper(auth, paper_id)
    out = stored(ExamPaperOut, paper)
    await db.execute(delete(SeatAssignment).where(SeatAssignment.exam_paper_id == paper.id))
    await db.execute(delete(ExamPaper).where(ExamPaper.id == paper.id))
    await audit(auth, "m21.examPaper.removed", "examPaper", paper.id, ["examId", "subjectOfferingId"])
    return out


async def _next_number(auth: Authorized, today: date) -> tuple[str, int]:
    """Prefix and highest number used in the tenant this year; the caller holds the ticket lock."""
    prefix = f"HT-{today.year}-"
    numbers = await auth.ctx.db.scalars(
        select(HallTicket.ticket_number).where(HallTicket.ticket_number.startswith(prefix, autoescape=True))
    )
    used = [int(tail) for number in numbers if (tail := number.removeprefix(prefix)).isascii() and tail.isdigit()]
    return prefix, max(used, default=0)


async def issue_tickets(auth: Authorized, exam_id: str) -> TicketsIssuedOut:
    """One ticket for each learner of the papers who never had one; a revoked ticket is not replaced."""
    db, now = auth.ctx.db, datetime.now(UTC)
    exam = await _exam(auth, exam_id)
    if exam.status not in {"scheduled", "running"}:
        raise conflict("status", "Tickets are for scheduled and running exams")
    learners = await db.scalars(
        select(Enrolment.learner_id)
        .join(SubjectOffering, SubjectOffering.class_group_id == Enrolment.class_group_id)
        .join(ExamPaper, ExamPaper.subject_offering_id == SubjectOffering.id)
        .where(
            ExamPaper.exam_id == exam.id,
            Enrolment.effective_from <= ExamPaper.date,
            func.coalesce(Enrolment.effective_to, ExamPaper.date) >= ExamPaper.date,
            Enrolment.learner_id.in_(select(Learner.id)),
            Enrolment.learner_id.not_in(select(HallTicket.learner_id).where(HallTicket.exam_id == exam.id)),
        )
        .distinct()
        .order_by(Enrolment.learner_id)
    )
    await lock(auth, "tickets:" + auth.ctx.tenant.tenant_id)
    prefix, last = await _next_number(auth, now.date())
    rows = [
        {
            "id": new_id("htk"),
            "tenant_id": auth.ctx.tenant.tenant_id,
            "exam_id": exam.id,
            "learner_id": learner_id,
            "ticket_number": f"{prefix}{last + index:05}",
            "issued_at": now,
            "revoked": False,
        }
        for index, learner_id in enumerate(learners, 1)
    ]
    if rows:
        await db.execute(insert(HallTicket), rows)
        await audit(auth, "m21.hallTickets.issued", "exam", exam.id, ["hallTickets"])
    return TicketsIssuedOut(issued=len(rows))


async def save_ticket(auth: Authorized, ticket_id: str, data: HallTicketIn) -> HallTicketOut:
    ticket = await found(auth, HallTicket, ticket_id)
    await _exam(auth, ticket.exam_id)
    ticket.revoked = data.revoked
    await auth.ctx.db.flush()
    action = "revoked" if data.revoked else "restored"
    await audit(auth, f"m21.hallTicket.{action}", "hallTicket", ticket.id, ["revoked"])
    return stored(HallTicketOut, ticket)
