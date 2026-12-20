"""M53 write guards, routes and replay."""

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
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m53 import boarders, service, writes
from nexus.modules.m53.models import AllocationSuggestion, BedAllocation, OutPass
from nexus.modules.m53.schemas import (
    AllocationDecisionIn,
    AllocationSuggestionOut,
    BedAllocationEndIn,
    BedAllocationIn,
    BedAllocationOut,
    HostelBlockIn,
    HostelBlockOut,
    HostelRoomIn,
    HostelRoomOut,
    MessSubscriptionIn,
    MessSubscriptionOut,
    OutPassDecisionIn,
    OutPassIn,
    OutPassOut,
    RollCallIn,
    RollCallMarkIn,
    RollCallMarkOut,
    RollCallOut,
)
from nexus.modules.m60.write_router import _parse
from nexus.modules.m60.writes import invalid_field

router = APIRouter(prefix="/api/v1", tags=["m53"])
_HEADER = idempotency.HEADER.lower().encode()


def _guard(permission: str, *, approval: bool = False) -> Callable[..., AsyncIterator[writes.Writer]]:
    guard = require(None if permission == service.RECORD else permission, "M53")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[writes.Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                used = (
                    service.MANAGE if permission == service.RECORD and auth.grants.has(service.MANAGE) else permission
                )
                if not auth.grants.has(used):
                    raise forbidden()
                profiles = await service.profiles(auth)
                staff = next((p.id for p in profiles if p.kind == "staff"), None)
                if permission == service.REQUEST:
                    kinds = {p.kind for p in profiles}
                    if approval:
                        if "guardian" not in kinds:
                            raise not_found()
                    elif not (
                        kinds.intersection({"guardian", "learner"}) or (staff and auth.grants.has(service.MANAGE))
                    ):
                        raise not_found()
                elif staff is None:
                    raise forbidden()
                yield writes.Writer(auth, used, staff)
        except SQLAlchemyError:
            raise ApiError(500, "internal", "Could not save the hostel record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manager = Annotated[writes.Writer, Depends(_guard(service.MANAGE), scope="function")]
Recorder = Annotated[writes.Writer, Depends(_guard(service.RECORD), scope="function")]
Requester = Annotated[writes.Writer, Depends(_guard(service.REQUEST), scope="function")]
Guardian = Annotated[writes.Writer, Depends(_guard(service.REQUEST, approval=True), scope="function")]
Approver = Annotated[writes.Writer, Depends(_guard(service.APPROVE), scope="function")]


async def _claim(writer: writes.Writer, request: Request, *, private: bool = False) -> str:
    raw_key = request.headers.get(idempotency.HEADER, "").strip()
    if not raw_key:
        raise invalid_field("Idempotency-Key")
    idempotency.check_key(raw_key)
    ctx = writer.auth.ctx
    scope = ("M53", ctx.tenant.tenant_id, ctx.user_id, request.method, request.url.path, raw_key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    scoped = Request({**request.scope, "headers": headers}, receive)
    await idempotency.claim(
        ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M53", replay_from_handler=private
    )
    return key


@router.post("/hostel-blocks", status_code=201)
async def create_block(writer: Manager, request: Request) -> HostelBlockOut:
    await _claim(writer, request)
    row = await writes.save_block(writer, _parse(HostelBlockIn, await request.body()), None)
    return row


@router.patch("/hostel-blocks/{row_id}")
async def patch_block(writer: Manager, request: Request, row_id: str) -> HostelBlockOut:
    await _claim(writer, request)
    row = await writes.save_block(writer, _parse(HostelBlockIn, await request.body()), row_id)
    return row


@router.post("/hostel-rooms", status_code=201)
async def create_room(writer: Manager, request: Request) -> HostelRoomOut:
    await _claim(writer, request)
    row = await writes.save_room(writer, _parse(HostelRoomIn, await request.body()), None)
    return HostelRoomOut.model_validate(row, from_attributes=True)


@router.patch("/hostel-rooms/{row_id}")
async def patch_room(writer: Manager, request: Request, row_id: str) -> HostelRoomOut:
    await _claim(writer, request)
    row = await writes.save_room(writer, _parse(HostelRoomIn, await request.body()), row_id)
    return HostelRoomOut.model_validate(row, from_attributes=True)


@router.post("/mess-subscriptions", status_code=201)
async def create_mess(writer: Manager, request: Request) -> MessSubscriptionOut:
    await _claim(writer, request)
    row = await writes.save_mess(writer, _parse(MessSubscriptionIn, await request.body()), None)
    return MessSubscriptionOut.model_validate(row, from_attributes=True)


@router.patch("/mess-subscriptions/{row_id}")
async def patch_mess(writer: Manager, request: Request, row_id: str) -> MessSubscriptionOut:
    await _claim(writer, request)
    row = await writes.save_mess(writer, _parse(MessSubscriptionIn, await request.body()), row_id)
    return MessSubscriptionOut.model_validate(row, from_attributes=True)


@router.post("/bed-allocations", status_code=201)
async def allocate(writer: Manager, request: Request) -> BedAllocationOut:
    await _claim(writer, request)
    row = await writes.allocate(writer, _parse(BedAllocationIn, await request.body()))
    return await service.reveal_allocation(row, request.app.state.field_cipher)


@router.post("/bed-allocations/{row_id}/end")
async def end(writer: Manager, request: Request, row_id: str, response: Response) -> BedAllocationOut:
    await _claim(writer, request, private=True)
    row = await writer.get(BedAllocation, row_id, lock=True)
    cipher = request.app.state.field_cipher
    replay_status = idempotency.replay_status(request)
    if replay_status is None:
        if row.status != "active":
            raise conflict()
        await writes.end(writer, row, _parse(BedAllocationEndIn, await request.body()), cipher)
    idempotency.answer_replay(response, replay_status)
    return await service.reveal_allocation(row, cipher)


@router.post("/allocation-suggestions/{row_id}/decide")
async def decide(writer: Manager, request: Request, row_id: str) -> AllocationSuggestionOut:
    await _claim(writer, request)
    row = await writer.get(AllocationSuggestion, row_id, lock=True)
    if row.decision != "pending":
        raise conflict()
    return AllocationSuggestionOut.model_validate(
        await writes.decide(writer, row, _parse(AllocationDecisionIn, await request.body())), from_attributes=True
    )


@router.post("/roll-calls", status_code=201)
async def start(writer: Recorder, request: Request, response: Response) -> RollCallOut:
    row, created = await boarders.start(writer, _parse(RollCallIn, await request.body()))
    if not created:
        response.status_code = 200
    return RollCallOut.model_validate(row, from_attributes=True)


@router.post("/roll-call-marks", status_code=201)
async def mark(writer: Recorder, request: Request, response: Response) -> RollCallMarkOut:
    row, created = await boarders.mark(writer, _parse(RollCallMarkIn, await request.body()))
    if not created:
        response.status_code = 200
    return RollCallMarkOut.model_validate(row, from_attributes=True)


@router.post("/out-passes", status_code=201)
async def request_pass(writer: Requester, request: Request, response: Response) -> OutPassOut:
    key = await _claim(writer, request, private=True)
    row_id = f"out-pass-{key}"
    cipher = request.app.state.field_cipher
    if idempotency.replay_status(request) is not None:
        row = await writer.get(OutPass, row_id)
        await boarders.request_scope(writer, row.learner_id)
        response.status_code = 200
    else:
        row = await boarders.request_pass(writer, _parse(OutPassIn, await request.body()), cipher, row_id)
    return await service.reveal(row, cipher)


@router.post("/out-passes/{row_id}/guardian-approve")
async def guardian_approve(writer: Guardian, request: Request, row_id: str) -> OutPassOut:
    await _claim(writer, request, private=True)
    row = await writer.get(OutPass, row_id, lock=True)
    await boarders.guardian_scope(writer, row)
    if idempotency.replay_status(request) is None:
        await boarders.approve_guardian(writer, row)
    return await service.reveal(row, request.app.state.field_cipher)


@router.post("/out-passes/{row_id}/decide")
async def decide_pass(writer: Approver, request: Request, row_id: str) -> OutPassOut:
    await _claim(writer, request, private=True)
    row = await writer.get(OutPass, row_id, lock=True)
    if idempotency.replay_status(request) is None:
        if row.status != "requested":
            raise conflict()
        await boarders.decide(writer, row, _parse(OutPassDecisionIn, await request.body()))
    return await service.reveal(row, request.app.state.field_cipher)
