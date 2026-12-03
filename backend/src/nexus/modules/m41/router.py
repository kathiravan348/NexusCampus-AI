"""M41 catalogue, session and booking endpoints."""

import re
from datetime import UTC, date, datetime, time
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.orm import InstrumentedAttribute
from starlette.datastructures import Headers
from starlette.routing import Match
from starlette.types import ASGIApp, Receive, Scope, Send

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.core.schemas import Contract
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m41 import service
from nexus.modules.m41.models import (
    CatalogueCourse,
    ClassSession,
    LevelExam,
    PackPurchase,
    PracticeFeedback,
    SessionBooking,
    SessionCourseRow,
    SessionPack,
)
from nexus.modules.m41.schemas import (
    BookingCancelIn,
    CatalogueCourseOut,
    ClassSessionOut,
    LevelExamOut,
    PackPurchaseIn,
    PackPurchaseOut,
    PracticeFeedbackOut,
    SessionBookingIn,
    SessionBookingOut,
    SessionPackOut,
)

router = APIRouter(prefix="/api/v1", tags=["m41 session courses"])
Reader = Annotated[Authorized, Depends(require(service.READ, "M41"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
LearnerId = Annotated[str | None, Query(alias="learnerId")]
DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
UTC_INSTANT = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]+)?)?Z")


class WriteIdempotency:
    """Let M41 check current staff access and return the stored row for each replay."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (
            scope["type"] == "http"
            and scope["method"] == "POST"
            and any(route.matches(scope)[0] == Match.FULL for route in router.routes)
        ):
            key = Headers(scope=scope).get("idempotency-key")
            scope = {
                **scope,
                "headers": [(name, value) for name, value in scope["headers"] if name != b"idempotency-key"],
                "state": {**scope.get("state", {}), "m41_request_key": key},
            }
        await self.app(scope, receive, send)


async def _page[Row: SessionCourseRow, Out: Contract](
    auth: Authorized, paging: PageQuery, model: type[Row], out: type[Out], *filters: ColumnElement[bool]
) -> Page[Out]:
    statement = select(model).where(model.tenant_id == auth.ctx.tenant.tenant_id, *filters)
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.subquery()))).scalar_one()
    rows = await db.scalars(statement.order_by(model.id).limit(paging.page_size).offset(paging.offset))
    return Page.of([out.model_validate(row, from_attributes=True) for row in rows], total, paging)


async def _learner_page[Row: SessionCourseRow, Out: Contract](
    auth: Authorized,
    page: PageQuery,
    model: type[Row],
    out: type[Out],
    column: InstrumentedAttribute[str],
    learner_id: str | None,
) -> Page[Out]:
    if learner_id is None:
        return await _page(auth, page, model, out)
    await service.found(auth.ctx.db, select(Learner.id).where(Learner.id == learner_id))
    return await _page(auth, page, model, out, column == learner_id)


def _invalid_boundary(field: str, message: str) -> ApiError:
    return ApiError(400, "invalid_request", "The request is not valid.", [ApiErrorDetail(path=field, message=message)])


def _boundary(value: str | None, field: str) -> datetime | None:
    if value is None:
        return None
    try:
        if DATE.fullmatch(value):
            return datetime.combine(date.fromisoformat(value), time.min if field == "from" else time.max, UTC)
        if UTC_INSTANT.fullmatch(value):
            return datetime.fromisoformat(value)
    except ValueError:
        pass
    raise _invalid_boundary(field, "must be YYYY-MM-DD or UTC ISO-8601")


@router.get("/catalogue-courses")
async def courses(auth: Reader, page: Paging) -> Page[CatalogueCourseOut]:
    return await _page(auth, page, CatalogueCourse, CatalogueCourseOut)


@router.get("/session-packs")
async def packs(auth: Reader, page: Paging) -> Page[SessionPackOut]:
    return await _page(auth, page, SessionPack, SessionPackOut)


@router.get("/pack-purchases")
async def purchases(auth: Reader, page: Paging, learner_id: LearnerId = None) -> Page[PackPurchaseOut]:
    return await _learner_page(auth, page, PackPurchase, PackPurchaseOut, PackPurchase.learner_id, learner_id)


@router.get("/class-sessions")
async def sessions(
    auth: Reader,
    page: Paging,
    from_value: Annotated[str | None, Query(alias="from")] = None,
    to_value: Annotated[str | None, Query(alias="to")] = None,
) -> Page[ClassSessionOut]:
    start = _boundary(from_value, "from")
    end = _boundary(to_value, "to")
    if start is not None and end is not None and start > end:
        raise _invalid_boundary("to", "must not be before from")
    filters = []
    if start is not None:
        filters.append(ClassSession.starts_at >= start)
    if end is not None:
        filters.append(ClassSession.starts_at <= end)
    return await _page(auth, page, ClassSession, ClassSessionOut, *filters)


@router.get("/session-bookings")
async def bookings(
    auth: Reader,
    page: Paging,
    session_id: Annotated[str | None, Query(alias="sessionId")] = None,
) -> Page[SessionBookingOut]:
    if session_id is None:
        return await _page(auth, page, SessionBooking, SessionBookingOut)
    await service.found(auth.ctx.db, select(ClassSession.id).where(ClassSession.id == session_id))
    return await _page(auth, page, SessionBooking, SessionBookingOut, SessionBooking.session_id == session_id)


@router.get("/level-exams")
async def exams(auth: Reader, page: Paging, learner_id: LearnerId = None) -> Page[LevelExamOut]:
    return await _learner_page(auth, page, LevelExam, LevelExamOut, LevelExam.learner_id, learner_id)


@router.get("/practice-feedback")
async def feedback(auth: Reader, page: Paging, learner_id: LearnerId = None) -> Page[PracticeFeedbackOut]:
    return await _learner_page(
        auth, page, PracticeFeedback, PracticeFeedbackOut, PracticeFeedback.learner_id, learner_id
    )


async def _writer(auth: Reader) -> service.Writer:
    forbidden = ApiError(403, "forbidden", "Your role does not allow this.")
    if not auth.grants.has(service.MANAGE):
        raise forbidden
    db = auth.ctx.db
    tenant_id = auth.ctx.tenant.tenant_id
    zone = await db.scalar(
        select(Institution.time_zone).where(Institution.tenant_id == tenant_id).order_by(Institution.id).limit(1)
    )
    if zone is None:
        raise forbidden
    now = service.now()
    today = now.astimezone(ZoneInfo(zone)).date()
    staff_id = await db.scalar(
        select(RoleProfile.id)
        .where(
            RoleProfile.tenant_id == tenant_id,
            RoleProfile.person_id == auth.ctx.person_id,
            RoleProfile.kind == "staff",
            RoleProfile.status == "active",
            RoleProfile.effective_from <= today,
            or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= today),
        )
        .limit(1)
    )
    if staff_id is None:
        raise forbidden
    return service.Writer(auth, now, today)


StaffWriter = Annotated[service.Writer, Depends(_writer, scope="function")]


def _body(schema: type[Contract]) -> dict[str, object]:
    return {"requestBody": {"required": True, "content": {"application/json": {"schema": schema.model_json_schema()}}}}


@router.post(
    "/pack-purchases", status_code=201, responses={200: {"model": PackPurchaseOut}}, openapi_extra=_body(PackPurchaseIn)
)
async def purchase(w: StaffWriter, request: Request, response: Response) -> PackPurchaseOut:
    row, created = await service.purchase_pack(w, request.state.m41_request_key, await request.body())
    if not created:
        response.status_code = 200
    return PackPurchaseOut.model_validate(row, from_attributes=True)


@router.post(
    "/session-bookings",
    status_code=201,
    responses={200: {"model": SessionBookingOut}},
    openapi_extra=_body(SessionBookingIn),
)
async def book(w: StaffWriter, request: Request, response: Response) -> SessionBookingOut:
    row, created = await service.book_session(w, request.state.m41_request_key, await request.body())
    if not created:
        response.status_code = 200
    return SessionBookingOut.model_validate(row, from_attributes=True)


@router.post("/session-bookings/{booking_id}/cancel", openapi_extra=_body(BookingCancelIn))
async def cancel(w: StaffWriter, booking_id: str, request: Request) -> SessionBookingOut:
    row = await service.cancel_booking(w, booking_id, request.state.m41_request_key, await request.body())
    return SessionBookingOut.model_validate(row, from_attributes=True)
