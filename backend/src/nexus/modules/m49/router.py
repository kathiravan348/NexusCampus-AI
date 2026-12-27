"""M49 read endpoints (shapes, scoping and errors as `m49.ts`, NEX-441)."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy import select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.router import KEY, _body
from nexus.modules.m47.service import read_page
from nexus.modules.m49 import service, writes
from nexus.modules.m49.models import (
    LeaveBalance,
    LeavePolicy,
    LeaveType,
    Shift,
    ShiftAssignment,
    StaffAttendanceDay,
    StaffClockEvent,
)
from nexus.modules.m49.schemas import (
    LeaveBalanceOut,
    LeavePolicyOut,
    LeaveTypeOut,
    ShiftAssignmentOut,
    ShiftOut,
    StaffAttendanceDayOut,
    StaffClockEventOut,
    StaffLeaveRequestOut,
)
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m49"])
Attendance = Annotated[Authorized, Depends(require(service.ATTENDANCE, "M49"), scope="function")]
Leave = Annotated[Authorized, Depends(require(service.LEAVE, "M49"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]
Clock = Annotated[Authorized, Depends(require(writes.CLOCK, "M49"), scope="function")]
Approve = Annotated[Authorized, Depends(require(service.APPROVE, "M49"), scope="function")]
StaffFilter = Annotated[str | None, Query(alias="staffProfileId")]
LeaveStatusFilter = Literal["pending", "approved", "rejected", "cancelled"] | None


@router.get("/shifts")
async def shifts(auth: Attendance, page: Paging) -> Page[ShiftOut]:
    return await read_page(auth, select(Shift).order_by(Shift.id), ShiftOut, page)


@router.get("/shift-assignments")
async def shift_assignments(auth: Attendance, page: Paging, staff: StaffFilter = None) -> Page[ShiftAssignmentOut]:
    statement = select(ShiftAssignment).order_by(ShiftAssignment.id)
    all_rows = auth.grants.has(service.MANAGE)
    return await service.scoped_page(auth, page, statement, ShiftAssignment, ShiftAssignmentOut, staff, all_rows)


@router.get("/staff-clock-events")
async def clock_events(auth: Attendance, page: Paging, staff: StaffFilter = None) -> Page[StaffClockEventOut]:
    statement = select(StaffClockEvent).order_by(StaffClockEvent.at.desc(), StaffClockEvent.id)
    all_rows = auth.grants.has(service.MANAGE)
    return await service.scoped_page(auth, page, statement, StaffClockEvent, StaffClockEventOut, staff, all_rows)


@router.get("/staff-attendance-days")
async def attendance_days(auth: Attendance, page: Paging, staff: StaffFilter = None) -> Page[StaffAttendanceDayOut]:
    model = StaffAttendanceDay
    statement = select(model).order_by(model.date.desc(), model.staff_profile_id)
    all_rows = auth.grants.has(service.MANAGE)
    return await service.scoped_page(auth, page, statement, model, StaffAttendanceDayOut, staff, all_rows)


@router.get("/leave-types")
async def leave_types(auth: Leave, page: Paging) -> Page[LeaveTypeOut]:
    return await read_page(auth, select(LeaveType).order_by(LeaveType.id), LeaveTypeOut, page)


@router.get("/leave-policies")
async def leave_policies(auth: Leave, page: Paging) -> Page[LeavePolicyOut]:
    return await read_page(auth, select(LeavePolicy).order_by(LeavePolicy.id), LeavePolicyOut, page)


@router.get("/leave-balances")
async def leave_balances(auth: Leave, page: Paging, staff: StaffFilter = None) -> Page[LeaveBalanceOut]:
    model = LeaveBalance
    statement = select(model).order_by(model.staff_profile_id, model.year, model.leave_type_id)
    sees_all = service.sees_all_leave(auth)
    return await service.scoped_page(auth, page, statement, model, LeaveBalanceOut, staff, sees_all)


@router.get("/staff-leave-requests")
async def leave_requests(
    auth: Leave, page: Paging, cipher: Cipher, staff: StaffFilter = None, status: LeaveStatusFilter = None
) -> Page[StaffLeaveRequestOut]:
    return await service.leave_page(auth, page, staff, cipher, status)


@router.get("/staff-leave-requests/{request_id}")
async def leave_request(auth: Leave, request_id: str, cipher: Cipher) -> StaffLeaveRequestOut:
    return await service.leave_request(auth, request_id, cipher)


@router.post("/staff-clock-events", status_code=201, openapi_extra=_body(writes.ClockEventIn))
async def record_clock(auth: Clock, request: Request, response: Response) -> StaffClockEventOut:
    event, created = await writes.record_clock(auth, request.headers.get(KEY), await request.body())
    response.status_code = 201 if created else 200
    return event


@router.post("/staff-leave-requests", status_code=201, openapi_extra=_body(writes.LeaveRequestIn))
async def apply_leave(auth: Leave, request: Request, cipher: Cipher) -> StaffLeaveRequestOut:
    return await writes.apply_leave(auth, request.headers.get(KEY), await request.body(), cipher)


@router.post("/staff-leave-requests/{request_id}/cancel")
async def cancel_leave(auth: Leave, request_id: str, request: Request, cipher: Cipher) -> StaffLeaveRequestOut:
    return await writes.cancel_leave(auth, request_id, request.headers.get(KEY), cipher)


@router.post("/staff-leave-requests/{request_id}/decision", openapi_extra=_body(writes.LeaveDecisionIn))
async def decide_leave(auth: Approve, request_id: str, request: Request, cipher: Cipher) -> StaffLeaveRequestOut:
    key = request.headers.get(KEY)
    return await writes.decide_leave(auth, request_id, key, await request.body(), cipher)
