"""Guarded M21 exam endpoints (order, errors and scope as `m21.ts`; seat plans replay via `Idempotency-Key`)."""

from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, Query, Response
from sqlalchemy import select

from nexus.core.bodies import parse_body
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m15.places import learners_at
from nexus.modules.m15.service import read_page
from nexus.modules.m21 import prints, setup
from nexus.modules.m21.models import Exam, ExamPaper, SeatAssignment
from nexus.modules.m21.schemas import (
    ExamCheckOut,
    ExamIn,
    ExamOut,
    ExamPaperIn,
    ExamPaperOut,
    ExamPrintIn,
    ExamPrintOut,
    ExamStatusIn,
    HallTicketIn,
    HallTicketOut,
    RevaluationRequestOut,
    SeatAssignmentOut,
    TicketsIssuedOut,
    exam_problems,
    paper_problems,
)
from nexus.modules.m21.service import MANAGE, READ, found, generate_seat_plan, revaluation_page, ticket_page
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m21 exams"])
Reader = Annotated[Authorized, Depends(require(READ, "M21"), scope="function")]
Member = Annotated[Authorized, Depends(require(None, "M21"), scope="function")]
Manager = Annotated[Authorized, Depends(require(MANAGE, "M21"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]


@router.get("/exams")
async def exams(auth: Reader, page: Paging) -> Page[ExamOut]:
    return await read_page(auth.ctx.db, select(Exam).order_by(Exam.list_order, Exam.id), ExamOut, page)


@router.get("/exams/{exam_id}/papers")
async def papers(exam_id: str, auth: Reader, page: Paging) -> Page[ExamPaperOut]:
    exam = await found(auth, Exam, exam_id)
    query = select(ExamPaper).where(ExamPaper.exam_id == exam.id).order_by(ExamPaper.list_order, ExamPaper.id)
    return await read_page(auth.ctx.db, query, ExamPaperOut, page)


@router.get("/exam-papers/{paper_id}/seats")
async def seats(paper_id: str, auth: Reader, page: Paging) -> Page[SeatAssignmentOut]:
    paper = await found(auth, ExamPaper, paper_id)
    query = (
        select(SeatAssignment)
        .where(SeatAssignment.exam_paper_id == paper.id, SeatAssignment.learner_id.in_(learners_at(auth, READ)))
        .order_by(SeatAssignment.list_order, SeatAssignment.id)
    )
    return await read_page(auth.ctx.db, query, SeatAssignmentOut, page)


@router.post("/exam-papers/{paper_id}/seat-plan")
async def seat_plan(paper_id: str, auth: Manager) -> Page[SeatAssignmentOut]:
    return await generate_seat_plan(auth, paper_id)


@router.get("/hall-tickets")
async def hall_tickets(
    auth: Member, page: Paging, learner_id: Annotated[str | None, Query(alias="learnerId")] = None
) -> Page[HallTicketOut]:
    return await ticket_page(auth, page, (learner_id or "").strip() or None)


@router.get("/revaluation-requests")
async def revaluation_requests(auth: Member, page: Paging, cipher: Cipher) -> Page[RevaluationRequestOut]:
    return await revaluation_page(auth, page, cipher)


Input = Annotated[Any, Body()]
Setup = Annotated[Authorized, Depends(require(MANAGE, "M21", people_only=True), scope="function")]
Printer = Annotated[Authorized, Depends(require(READ, "M21", people_only=True), scope="function")]


@router.post("/exams", status_code=201)
async def post_exam(auth: Setup, body: Input) -> ExamOut:
    return await setup.save_exam(auth, parse_body(ExamIn, body, exam_problems))


@router.put("/exams/{exam_id}")
async def put_exam(auth: Setup, exam_id: str, body: Input) -> ExamOut:
    return await setup.save_exam(auth, parse_body(ExamIn, body, exam_problems), exam_id)


@router.post("/exams/{exam_id}/status")
async def post_exam_status(auth: Setup, exam_id: str, body: Input) -> ExamOut:
    return await setup.move(auth, exam_id, parse_body(ExamStatusIn, body))


@router.get("/exams/{exam_id}/check")
async def get_exam_check(auth: Setup, exam_id: str) -> ExamCheckOut:
    return await setup.check(auth, exam_id)


@router.post("/exams/{exam_id}/papers", status_code=201)
async def post_exam_paper(auth: Setup, exam_id: str, body: Input) -> ExamPaperOut:
    return await setup.save_paper(auth, parse_body(ExamPaperIn, body, paper_problems), exam_id=exam_id)


@router.put("/exam-papers/{paper_id}")
async def put_exam_paper(auth: Setup, paper_id: str, body: Input) -> ExamPaperOut:
    return await setup.save_paper(auth, parse_body(ExamPaperIn, body, paper_problems), paper_id=paper_id)


@router.delete("/exam-papers/{paper_id}")
async def delete_exam_paper(auth: Setup, paper_id: str) -> ExamPaperOut:
    return await setup.remove_paper(auth, paper_id)


@router.post("/exams/{exam_id}/hall-tickets")
async def post_hall_tickets(auth: Setup, exam_id: str) -> TicketsIssuedOut:
    return await setup.issue_tickets(auth, exam_id)


@router.put("/hall-tickets/{ticket_id}")
async def put_hall_ticket(auth: Setup, ticket_id: str, body: Input) -> HallTicketOut:
    return await setup.save_ticket(auth, ticket_id, parse_body(HallTicketIn, body))


@router.post("/exam-prints")
async def post_exam_print(auth: Printer, body: Input, response: Response) -> ExamPrintOut:
    response.headers["Cache-Control"] = "private, no-store"
    return await prints.exam_print(auth, parse_body(ExamPrintIn, body))
