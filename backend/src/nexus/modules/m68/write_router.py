"""Guarded M68 write routes."""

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
from nexus.modules.m47.service import forbidden, not_found
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.write_router import _parse
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m67.service import staff_actor
from nexus.modules.m68 import logbook, service, writes
from nexus.modules.m68.models import EmployerReview, LogbookEntry, LogbookSummary
from nexus.modules.m68.schemas import (
    DecideIn,
    EmployerReviewOut,
    InternshipIn,
    InternshipOut,
    InternshipPatch,
    LogbookEntryOut,
    LogbookSummaryOut,
    ReturnIn,
    ReviewIn,
    WeekIn,
)

router = APIRouter(prefix="/api/v1", tags=["m68"])
_HEADER = idempotency.HEADER.lower().encode()


def _guard(permission: str) -> Callable[..., AsyncIterator[Writer]]:
    guard = require(None, "M68")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                used = service.MANAGE if permission == service.READ and auth.grants.has(service.MANAGE) else permission
                if not auth.grants.has(used):
                    raise forbidden()
                staff = await staff_actor(auth)
                if permission != service.WRITE and staff is None:
                    raise forbidden()
                await auth.ctx.db.execute(
                    select(func.pg_advisory_xact_lock(func.hashtextextended(f"m68:{auth.ctx.tenant.tenant_id}", 0)))
                )
                yield Writer(auth, used, staff)
        except SQLAlchemyError:
            raise ApiError(500, "internal", "Could not save the internship record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manager = Annotated[Writer, Depends(_guard(service.MANAGE), scope="function")]
Reviewer = Annotated[Writer, Depends(_guard(service.READ), scope="function")]
LearnerWriter = Annotated[Writer, Depends(_guard(service.WRITE), scope="function")]
Approver = Annotated[Writer, Depends(_guard(service.APPROVE), scope="function")]


async def claim(writer: Writer, request: Request, *, private: bool = False) -> str:
    key = request.headers.get(idempotency.HEADER, "").strip()
    if not key:
        raise invalid_field("Idempotency-Key")
    ctx = writer.auth.ctx
    scope = ("M68", ctx.tenant.tenant_id, ctx.user_id, request.method, request.url.path, key)
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    key = sha256(repr(scope).encode()).hexdigest()
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    scoped = Request({**request.scope, "headers": headers}, receive)
    try:
        await idempotency.claim(
            ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M68", replay_from_handler=private
        )
    except idempotency.Replay as replay:
        raise idempotency.Replay(200, replay.body) from None
    return key


@router.post("/internships", status_code=201)
async def create(writer: Manager, request: Request) -> InternshipOut:
    await claim(writer, request)
    return await writes.create(writer, _parse(InternshipIn, await request.body()))


@router.patch("/internships/{row_id}")
async def patch(writer: Manager, request: Request, row_id: str, response: Response) -> InternshipOut:
    row = await service.scoped(writer.auth, row_id, write=True)
    await claim(writer, request, private=True)
    if idempotency.replay_status(request) is not None:
        idempotency.answer_replay(response, 200)
        return await service.internship_out(row, request.app.state.field_cipher)
    return await writes.patch(
        writer, row, _parse(InternshipPatch, await request.body()), request.app.state.field_cipher
    )


@router.post("/internships/{row_id}/employer-reviews", status_code=201)
async def review(writer: Reviewer, request: Request, row_id: str, response: Response) -> EmployerReviewOut:
    row = await service.scoped(writer.auth, row_id, write=True)
    key = await claim(writer, request, private=True)
    review_id = f"employer-review-{key}"
    cipher = request.app.state.field_cipher
    if idempotency.replay_status(request) is not None:
        saved = await service.row_of(writer.auth, EmployerReview, review_id)
        if saved.internship_id != row.id:
            raise not_found()
        idempotency.answer_replay(response, 200)
        return await service.review_out(saved, cipher)
    return await writes.review(writer, row, _parse(ReviewIn, await request.body()), cipher, review_id)


@router.post("/logbook-entries", status_code=201)
async def save(writer: LearnerWriter, request: Request, response: Response) -> LogbookEntryOut:
    raw = await request.body()
    try:
        data = json.loads(raw)
    except (ValueError, UnicodeError):
        raise not_found() from None
    if not isinstance(data, dict) or not isinstance(data.get("internshipId"), str):
        raise not_found()
    internship = await service.own_internship(writer.auth, data["internshipId"])
    entry, status = await logbook.save(writer, internship, _parse(WeekIn, raw), request.app.state.field_cipher)
    response.status_code = status
    return entry


async def entry_scope(writer: Writer, row_id: str) -> LogbookEntry:
    row = await service.row_of(writer.auth, LogbookEntry, row_id)
    await service.scoped(writer.auth, row.internship_id, write=True)
    return row


@router.post("/logbook-entries/{row_id}/approve")
async def approve(writer: Approver, request: Request, row_id: str, response: Response) -> LogbookEntryOut:
    row = await entry_scope(writer, row_id)
    await claim(writer, request, private=True)
    if idempotency.replay_status(request) is not None:
        idempotency.answer_replay(response, 200)
        return await service.entry_out(row, request.app.state.field_cipher)
    return await logbook.approve(writer, row, request.app.state.field_cipher)


@router.post("/logbook-entries/{row_id}/return")
async def return_week(writer: Approver, request: Request, row_id: str, response: Response) -> LogbookEntryOut:
    row = await entry_scope(writer, row_id)
    await claim(writer, request, private=True)
    if idempotency.replay_status(request) is not None:
        idempotency.answer_replay(response, 200)
        return await service.entry_out(row, request.app.state.field_cipher)
    return await logbook.return_week(
        writer, row, _parse(ReturnIn, await request.body()), request.app.state.field_cipher
    )


@router.post("/logbook-summaries/{row_id}/decide")
async def decide(writer: Approver, request: Request, row_id: str, response: Response) -> LogbookSummaryOut:
    row = await service.row_of(writer.auth, LogbookSummary, row_id)
    await service.scoped(writer.auth, row.internship_id, write=True)
    await claim(writer, request, private=True)
    if idempotency.replay_status(request) is not None:
        idempotency.answer_replay(response, 200)
        return await service.summary_out(row, request.app.state.field_cipher)
    return await logbook.decide(writer, row, _parse(DecideIn, await request.body()), request.app.state.field_cipher)
