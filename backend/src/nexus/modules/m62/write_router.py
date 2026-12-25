"""M62 write guards, scoped replay and resource transitions."""

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from hashlib import sha256
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import guard_of, require
from nexus.modules.m47.service import conflict, forbidden, not_found, own_active_staff
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m61.schemas import FetchOut, UploadOut
from nexus.modules.m62 import case_writes, files, service, writes
from nexus.modules.m62.models import BehaviourIncident, CounsellingSession, RiskSignal, SafeguardingCase
from nexus.modules.m62.schemas import (
    CaseIn,
    CaseOut,
    CaseUpdateIn,
    ChronologyIn,
    ChronologyOut,
    DecisionIn,
    IncidentEscalateIn,
    IncidentIn,
    IncidentOut,
    PointIn,
    PointOut,
    RiskOut,
    SessionIn,
    SessionOut,
    SessionUpdateIn,
    SettingIn,
    SettingOut,
    WellbeingFileOut,
    WellbeingFileUploadIn,
)
from nexus.modules.m85.write_router import _parse

router = APIRouter(prefix="/api/v1", tags=["m62"])
_HEADER = idempotency.HEADER.lower().encode()


def _guard(permission: str, *, required: bool = True) -> Callable[..., AsyncIterator[writes.Writer]]:
    guard = require(permission, "M62")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[writes.Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                staff = await own_active_staff(auth)
                key = request.headers.get(idempotency.HEADER, "").strip()
                if required and not key:
                    raise invalid_field("Idempotency-Key")
                yield writes.Writer(auth, staff, permission)
        except SQLAlchemyError:
            raise ApiError(500, "internal", "Could not save the wellbeing record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


PointRecorder = Annotated[writes.Writer, Depends(_guard(service.RECORD, required=False), scope="function")]
Recorder = Annotated[writes.Writer, Depends(_guard(service.RECORD), scope="function")]
Counselling = Annotated[writes.Writer, Depends(_guard(service.COUNSELLING), scope="function")]
Safeguarding = Annotated[writes.Writer, Depends(_guard(service.SAFEGUARDING), scope="function")]


FileSafeguarding = Annotated[writes.Writer, Depends(_guard(service.SAFEGUARDING, required=False), scope="function")]


async def _claim(writer: writes.Writer, request: Request) -> None:
    key = request.headers.get(idempotency.HEADER, "").strip()
    if len(key) > 128 or any(not 32 <= ord(char) <= 126 for char in key):
        raise invalid_field("Idempotency-Key")
    ctx = writer.auth.ctx
    scope = ("M62", ctx.tenant.tenant_id, ctx.user_id, request.method, request.url.path, key)
    scoped_key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, scoped_key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    scoped = Request({**request.scope, "headers": headers}, receive)
    await idempotency.claim(ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M62")


@router.post("/behaviour-points", status_code=201)
async def award(writer: PointRecorder, request: Request, response: Response) -> PointOut:
    cipher = request.app.state.field_cipher
    row, created = await writes.award(writer, _parse(PointIn, await request.body()), cipher)
    if not created:
        response.status_code = 200
    return await service.reveal(writer.auth, row, PointOut, cipher)


@router.post("/behaviour-incidents", status_code=201)
async def incident(writer: Recorder, request: Request) -> IncidentOut:
    await _claim(writer, request)
    cipher = request.app.state.field_cipher
    row = await writes.incident(writer, _parse(IncidentIn, await request.body()), cipher)
    return await service.reveal(writer.auth, row, IncidentOut, cipher, right=service.RECORD)


@router.post("/counselling-sessions", status_code=201)
async def session(writer: Counselling, request: Request) -> SessionOut:
    await _claim(writer, request)
    cipher = request.app.state.field_cipher
    row = await writes.session(writer, _parse(SessionIn, await request.body()), cipher)
    return await service.reveal(writer.auth, row, SessionOut, cipher)


@router.patch("/counselling-sessions/{row_id}")
async def update_session(writer: Counselling, request: Request, row_id: str) -> SessionOut:
    row = await service.own_row(writer.auth, CounsellingSession, row_id, service.COUNSELLING, lock=True)
    if row.counsellor_staff_profile_id != writer.staff_id:
        raise forbidden()
    await _claim(writer, request)
    cipher = request.app.state.field_cipher
    await writes.update_session(writer, row, _parse(SessionUpdateIn, await request.body()), cipher)
    return await service.reveal(writer.auth, row, SessionOut, cipher)


@router.post("/safeguarding-cases", status_code=201)
async def open_case(writer: Safeguarding, request: Request) -> CaseOut:
    await _claim(writer, request)
    row = await case_writes.open_case(writer, _parse(CaseIn, await request.body()))
    return CaseOut.model_validate(row, from_attributes=True)


@router.post("/behaviour-incidents/{row_id}/escalate", status_code=201)
async def escalate(writer: Safeguarding, request: Request, row_id: str) -> CaseOut:
    incident = await service.own_row(writer.auth, BehaviourIncident, row_id, service.SAFEGUARDING, lock=True)
    await _claim(writer, request)
    if incident.escalated_case_id is not None:
        raise conflict()
    row = await case_writes.escalate(writer, incident, _parse(IncidentEscalateIn, await request.body()))
    return CaseOut.model_validate(row, from_attributes=True)


@router.patch("/safeguarding-cases/{row_id}")
async def update_case(writer: Safeguarding, request: Request, row_id: str) -> CaseOut:
    row = await service.own_row(writer.auth, SafeguardingCase, row_id, service.SAFEGUARDING, lock=True)
    await _claim(writer, request)
    if row.status == "closed":
        raise conflict()
    await case_writes.update_case(writer, row, _parse(CaseUpdateIn, await request.body()))
    return CaseOut.model_validate(row, from_attributes=True)


@router.post("/safeguarding-cases/{row_id}/chronology", status_code=201)
async def chronology(writer: Safeguarding, request: Request, row_id: str) -> ChronologyOut:
    case = await service.own_row(writer.auth, SafeguardingCase, row_id, service.SAFEGUARDING, lock=True)
    await _claim(writer, request)
    if case.status == "closed":
        raise conflict()
    cipher = request.app.state.field_cipher
    row = await case_writes.chronology(writer, case, _parse(ChronologyIn, await request.body()), cipher)
    return await service.reveal(writer.auth, row, ChronologyOut, cipher)


@router.post("/risk-signals/{row_id}/decide")
async def decide(writer: Safeguarding, request: Request, row_id: str) -> RiskOut:
    await service.setting_lock(writer.auth)
    if not (await service.setting(writer.auth)).enabled:
        raise not_found()
    row = await service.own_row(writer.auth, RiskSignal, row_id, service.SAFEGUARDING, lock=True)
    await _claim(writer, request)
    if row.decision != "pending":
        raise conflict()
    await case_writes.decide(writer, row, _parse(DecisionIn, await request.body()))
    return await service.reveal(writer.auth, row, RiskOut, request.app.state.field_cipher)


@router.put("/risk-signal-setting")
async def setting(writer: Safeguarding, request: Request) -> SettingOut:
    await service.setting_lock(writer.auth)
    row = await service.setting_row(writer.auth, lock=True)
    await _claim(writer, request)
    result = await case_writes.setting(writer, row, _parse(SettingIn, await request.body()), request.app.state.settings)
    return SettingOut.model_validate(result, from_attributes=True)


@router.post("/wellbeing-files/uploads", status_code=201)
async def upload(writer: Safeguarding, request: Request) -> UploadOut:
    await _claim(writer, request)
    return await files.initiate(writer, _parse(WellbeingFileUploadIn, await request.body()), request)


@router.post("/wellbeing-files/{row_id}/complete")
async def complete(writer: FileSafeguarding, request: Request, row_id: str) -> WellbeingFileOut:
    row = await files.own_file(writer, row_id, lock=True)
    return await files.complete(writer, row, request)


@router.get("/wellbeing-files/{row_id}/file")
async def fetch(writer: FileSafeguarding, request: Request, response: Response, row_id: str) -> FetchOut:
    row = await files.own_file(writer, row_id)
    return await files.link(writer, row, request, response)
