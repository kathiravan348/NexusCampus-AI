"""Guarded M17 attendance endpoints (order, errors and masking as `m17.ts`; marks replay via `Idempotency-Key`)."""

from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, Query, Request, Response

from nexus.core.bodies import parse_body
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m17 import arrival_check, papers, sessions
from nexus.modules.m17.schemas import (
    AttendanceMarkIn,
    AttendanceMarkOut,
    AttendanceSessionOut,
    LeaveRequestOut,
    PaperIn,
    PaperOut,
    RosterEntryOut,
    SessionIn,
)
from nexus.modules.m17.service import (
    READ,
    active_staff,
    create_mark,
    leave_page,
    mark_page,
    roster_of,
    roster_page,
    session_of,
    session_page,
)
from nexus.modules.m52 import clearance
from nexus.modules.m66 import away
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m17 attendance"])
Reader = Annotated[Authorized, Depends(require(READ, "M17"), scope="function")]
StaffReader = Annotated[Authorized, Depends(require(READ, "M17", people_only=True), scope="function")]
Member = Annotated[Authorized, Depends(require(None, "M17"), scope="function")]
Marker = Annotated[Authorized, Depends(require("m17.attendance.mark", "M17"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]


@router.get("/attendance-sessions")
async def attendance_sessions(
    auth: StaffReader, page: Paging, class_group_id: Annotated[str | None, Query(alias="classGroupId")] = None
) -> Page[AttendanceSessionOut]:
    return await session_page(auth, page, (class_group_id or "").strip() or None)


@router.get("/attendance-sessions/{session_id}/marks")
async def marks(session_id: str, auth: Member, page: Paging, cipher: Cipher) -> Page[AttendanceMarkOut]:
    return await mark_page(auth, page, session_id, cipher)


@router.get("/attendance-sessions/{session_id}/roster")
async def roster(session_id: str, auth: StaffReader, page: Paging) -> Page[RosterEntryOut]:
    return await roster_page(auth, page, session_id)


@router.post(
    "/attendance-sessions/{session_id}/marks",
    status_code=201,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"application/json": {"schema": AttendanceMarkIn.model_json_schema(by_alias=True)}},
        }
    },
)
async def post_mark(session_id: str, auth: Marker, request: Request, cipher: Cipher) -> AttendanceMarkOut:
    # The mock's order: module → permission (guard) → active staff profile → session → open → body → roster.
    staff = await active_staff(auth)
    return await create_mark(auth, session_id, await request.body(), cipher, staff)


@router.get("/leave-requests")
async def leave_requests(auth: Member, page: Paging, cipher: Cipher) -> Page[LeaveRequestOut]:
    return await leave_page(auth, page, cipher)


SessionWriter = Annotated[
    Authorized, Depends(require("m17.attendance.mark", "M17", people_only=True), scope="function")
]


@router.post("/attendance-sessions", status_code=201)
async def open_session(auth: SessionWriter, body: Annotated[Any, Body()]) -> AttendanceSessionOut:
    return await sessions.create(auth, parse_body(SessionIn, body))


@router.post("/attendance-sessions/{session_id}/submit")
async def submit_session(auth: SessionWriter, session_id: str) -> AttendanceSessionOut:
    return await sessions.advance(auth, session_id, lock=False)


@router.post("/attendance-sessions/{session_id}/lock")
async def lock_session(auth: SessionWriter, session_id: str) -> AttendanceSessionOut:
    return await sessions.advance(auth, session_id, lock=True)


@router.post("/attendance-papers")
async def attendance_paper(auth: StaffReader, body: Annotated[Any, Body()], response: Response) -> PaperOut:
    response.headers["Cache-Control"] = "private, no-store"
    return await papers.paper(auth, parse_body(PaperIn, body))


@router.get("/attendance-sessions/{session_id}/bus-arrivals")
async def bus_arrivals(auth: StaffReader, session_id: str, page: Paging) -> Page[clearance.Arrival]:
    await active_staff(auth)
    session = await session_of(auth, session_id, right="m17.attendance.mark")
    await session_of(auth, session_id, right=READ)
    roster = {entry.learner_id for entry in await roster_of(auth, session)}
    return await clearance.suggestions(auth, session.date, roster, page)


@router.get("/attendance-sessions/{session_id}/days-away")
async def days_away(auth: StaffReader, session_id: str, page: Paging) -> Page[away.DayAway]:
    await active_staff(auth)
    session = await session_of(auth, session_id, right="m17.attendance.mark")
    await session_of(auth, session_id, right=READ)
    roster = {entry.learner_id for entry in await roster_of(auth, session)}
    return await away.suggestions(auth, session, roster, page)


@router.get("/attendance-sessions/{session_id}/arrival-check")
async def arrival_gaps(auth: StaffReader, session_id: str, page: Paging) -> Page[arrival_check.Gap]:
    await active_staff(auth)
    session = await session_of(auth, session_id, right="m17.attendance.mark")
    await session_of(auth, session_id, right=READ)
    roster = {entry.learner_id for entry in await roster_of(auth, session)}
    items = await arrival_check.compare(auth, session, roster)
    return Page.of(items[page.offset : page.offset + page.page_size], len(items), page)
