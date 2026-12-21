"""M69 guarded writes and file routes."""

import json
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from hashlib import sha256
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import guard_of, require
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.write_router import _parse
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m61.schemas import FetchOut, UploadOut
from nexus.modules.m69 import files, service, writes
from nexus.modules.m69.models import Agreement, Checklist, Enrolment, InternationalFile, Profile, Transfer, Visa
from nexus.modules.m69.schemas import (
    AgreementIn,
    AgreementOut,
    AgreementPatch,
    ChecklistOut,
    DecideChecklist,
    DecideTransfer,
    EnrolmentIn,
    EnrolmentOut,
    FileOut,
    ProfileIn,
    ProfileOut,
    ProfilePatch,
    StatusIn,
    TransferIn,
    TransferOut,
    UploadIn,
    VisaIn,
    VisaOut,
    VisaPatch,
)

router = APIRouter(prefix="/api/v1", tags=["m69"])
_HEADER = idempotency.HEADER.lower().encode()


def _guard(permission: str | None) -> Callable[..., AsyncIterator[Writer]]:
    guard = require(None, "M69")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                if permission is not None:
                    if not auth.grants.has(permission):
                        raise forbidden()
                    used = permission
                else:
                    used = service.READ if auth.grants.has(service.READ) else service.MANAGE
                    if not auth.grants.has(used):
                        raise forbidden()
                actor = await service.staff_actor(auth)
                if actor is None:
                    raise forbidden()
                await auth.ctx.db.execute(
                    select(func.pg_advisory_xact_lock(func.hashtextextended(f"m69:{auth.ctx.tenant.tenant_id}", 0)))
                )
                yield Writer(auth, used, actor)
        except SQLAlchemyError:
            raise ApiError(500, "internal", "Could not save the international record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manager = Annotated[Writer, Depends(_guard(service.MANAGE), scope="function")]
Decider = Annotated[Writer, Depends(_guard(service.DECIDE), scope="function")]
FileWriter = Annotated[Writer, Depends(_guard(None), scope="function")]


async def claim(
    writer: Writer, request: Request, *, upload: bool = False, body_hash: bool = False, private: bool = False
) -> None:
    key = request.headers.get(idempotency.HEADER, "").strip()
    if not key or ((upload or body_hash) and (len(key) > 128 or any(not 32 <= ord(c) <= 126 for c in key))):
        raise invalid_field("Idempotency-Key")
    ctx = writer.auth.ctx
    scope = ("M69", ctx.tenant.tenant_id, ctx.user_id, request.method, request.url.path, key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body() if upload or body_hash or private else b""

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    scoped = Request({**request.scope, "headers": headers}, receive)
    try:
        await idempotency.claim(
            ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M69", replay_from_handler=private
        )
    except idempotency.Replay as replay:
        data = replay.body
        if not isinstance(data, dict):
            raise not_found() from None
        row_id = data.get("fileId" if upload else "id")
        if not isinstance(row_id, str):
            raise not_found() from None
        path = request.url.path
        if upload:
            await service.row_of(writer.auth, InternationalFile, row_id)
        elif "/international-profiles" in path:
            await service.row_of(writer.auth, Profile, row_id)
        elif "/visa-records" in path:
            await service.row_of(writer.auth, Visa, row_id)
        elif "/exchange-agreements" in path:
            await service.row_of(writer.auth, Agreement, row_id)
        elif "/exchange-enrolments" in path:
            await service.row_of(writer.auth, Enrolment, row_id)
        elif "/credit-transfers" in path:
            await service.row_of(writer.auth, Transfer, row_id)
        elif "/mobility-checklists" in path:
            await service.row_of(writer.auth, Checklist, row_id)
        raise


@router.post("/international-profiles", status_code=201)
async def profile_post(writer: Manager, request: Request) -> ProfileOut:
    await claim(writer, request)
    return await writes.profile(writer, _parse(ProfileIn, await request.body()))


@router.patch("/international-profiles/{row_id}")
async def profile_patch(writer: Manager, request: Request, row_id: str) -> ProfileOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Profile, row_id)
    return await writes.profile(writer, _parse(ProfilePatch, await request.body()), row)


@router.post("/visa-records", status_code=201)
async def visa_post(writer: Manager, request: Request) -> VisaOut:
    await claim(writer, request)
    return await writes.visa(writer, _parse(VisaIn, await request.body()), request.app.state.field_cipher)


@router.patch("/visa-records/{row_id}")
async def visa_patch(writer: Manager, request: Request, row_id: str) -> VisaOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Visa, row_id)
    return await writes.visa(writer, _parse(VisaPatch, await request.body()), request.app.state.field_cipher, row)


@router.post("/exchange-agreements", status_code=201)
async def agreement_post(writer: Manager, request: Request) -> AgreementOut:
    await claim(writer, request)
    return await writes.agreement(writer, _parse(AgreementIn, await request.body()))


@router.patch("/exchange-agreements/{row_id}")
async def agreement_patch(writer: Manager, request: Request, row_id: str) -> AgreementOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Agreement, row_id)
    return await writes.agreement(writer, _parse(AgreementPatch, await request.body()), row)


@router.post("/exchange-enrolments", status_code=201)
async def nominate(writer: Manager, request: Request) -> EnrolmentOut:
    await claim(writer, request)
    return await writes.nominate(writer, _parse(EnrolmentIn, await request.body()))


@router.post("/exchange-enrolments/{row_id}/status")
async def enrolment_status(writer: Manager, request: Request, row_id: str) -> EnrolmentOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Enrolment, row_id)
    return await writes.status(writer, row, _parse(StatusIn, await request.body()))


@router.post("/credit-transfers/{row_id}/decide")
async def transfer_decide(writer: Decider, request: Request, row_id: str) -> TransferOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Transfer, row_id)
    if row.status != "requested":
        raise conflict()
    return await writes.decide_transfer(
        writer, row, _parse(DecideTransfer, await request.body()), request.app.state.field_cipher
    )


@router.post("/mobility-checklists/{row_id}/decide")
async def checklist_decide(writer: Manager, request: Request, row_id: str, response: Response) -> ChecklistOut:
    await claim(writer, request, private=True)
    row = await service.row_of(writer.auth, Checklist, row_id)
    status = idempotency.replay_status(request)
    if status is not None:
        idempotency.answer_replay(response, status)
        return await service.checklist_out(row, request.app.state.field_cipher)
    if row.decision != "pending":
        raise conflict()
    return await writes.decide_checklist(
        writer, row, _parse(DecideChecklist, await request.body()), request.app.state.field_cipher
    )


@router.post("/international-files/uploads", status_code=201)
async def upload(writer: Manager, request: Request) -> UploadOut:
    await claim(writer, request, upload=True)
    raw = await request.body()
    try:
        json.loads(raw)
    except (ValueError, UnicodeError):
        raise invalid_field("body") from None
    return await files.initiate(writer, _parse(UploadIn, raw), request)


@router.post("/international-files/{row_id}/complete")
async def complete(writer: Manager, request: Request, row_id: str) -> FileOut:
    row = await service.row_of(writer.auth, InternationalFile, row_id)
    return await files.complete(writer, row, request)


@router.get("/international-files/{row_id}/file")
async def fetch(writer: FileWriter, request: Request, response: Response, row_id: str) -> FetchOut:
    row = await service.row_of(writer.auth, InternationalFile, row_id)
    return await files.link(writer, row, request, response)


@router.post("/credit-transfers", status_code=201)
async def request_transfer(writer: Manager, request: Request) -> TransferOut:
    await claim(writer, request, body_hash=True)
    raw = await request.body()
    try:
        json.loads(raw)
    except (ValueError, UnicodeError):
        raise invalid_field("body") from None
    return await files.request_transfer(writer, _parse(TransferIn, raw), request)
