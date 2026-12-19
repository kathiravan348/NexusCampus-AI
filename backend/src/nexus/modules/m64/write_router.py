"""M64 guarded writes and replay."""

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
from nexus.modules.m47.service import conflict, forbidden
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.write_router import _parse
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m64 import service, tickets, writes
from nexus.modules.m64.models import (
    CampusEvent,
    Club,
    ClubMembership,
    EventPlanDraft,
    EventRegistration,
    HousePoint,
)
from nexus.modules.m64.schemas import (
    CampusEventOut,
    CheckIn,
    ClubIn,
    ClubMembershipOut,
    ClubOut,
    ClubPatch,
    DecisionIn,
    EventIn,
    EventPatch,
    EventPlanDraftOut,
    EventRegistrationOut,
    HousePointOut,
    MembershipIn,
    PointIn,
    RegistrationIn,
)

router = APIRouter(prefix="/api/v1", tags=["m64"])
_HEADER = idempotency.HEADER.lower().encode()


def _guard(*permissions: str, staff: bool = True) -> Callable[..., AsyncIterator[Writer]]:
    guard = require(None, "M64")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                permission = next((p for p in permissions if auth.grants.has(p)), None)
                if permission is None:
                    raise forbidden()
                staff_id = await service.staff_id(auth)
                if staff_id is None and (staff or permission == service.MANAGE):
                    raise forbidden()
                yield Writer(auth, permission, staff_id)
        except SQLAlchemyError:
            raise ApiError(500, "internal", "Could not save the activities record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manager = Annotated[Writer, Depends(_guard(service.MANAGE), scope="function")]
Member = Annotated[Writer, Depends(_guard(service.MANAGE, service.REGISTER), scope="function")]
Ticket = Annotated[Writer, Depends(_guard(service.MANAGE, service.REGISTER, staff=False), scope="function")]
Awarder = Annotated[Writer, Depends(_guard(service.MANAGE, service.AWARD), scope="function")]


async def claim(writer: Writer, request: Request, *, private: bool = False) -> str:
    key = request.headers.get(idempotency.HEADER, "").strip()
    if not key:
        raise invalid_field("Idempotency-Key")
    idempotency.check_key(key)
    ctx = writer.auth.ctx
    scope = ("M64", ctx.tenant.tenant_id, ctx.user_id, request.method, request.url.path, key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    scoped = Request({**request.scope, "headers": headers}, receive)
    try:
        await idempotency.claim(
            ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M64", replay_from_handler=private
        )
    except idempotency.Replay as replay:
        if isinstance(replay.body, dict):
            if request.url.path.startswith("/api/v1/event-registrations"):
                registration = await service.scoped_registration(writer.auth, replay.body["id"])
                replay.body["providerReference"] = (
                    registration.provider_reference if writer.auth.grants.has(service.MANAGE) else None
                )
            if request.url.path.startswith("/api/v1/club-memberships"):
                row = await writes.own_row(writer.auth, ClubMembership, replay.body["id"])
                await service.scope_club(writer.auth, row.club_id)
        raise idempotency.Replay(200, replay.body) from None
    return key


@router.post("/campus-events", status_code=201)
async def create_event(writer: Manager, request: Request) -> CampusEventOut:
    await claim(writer, request)
    return await writes.event(writer, _parse(EventIn, await request.body()))


@router.patch("/campus-events/{row_id}")
async def patch_event(writer: Manager, request: Request, row_id: str) -> CampusEventOut:
    await claim(writer, request)
    row = await writes.own_row(writer.auth, CampusEvent, row_id, lock=True)
    return await writes.event(writer, _parse(EventPatch, await request.body()), row)


@router.post("/clubs", status_code=201)
async def create_club(writer: Manager, request: Request) -> ClubOut:
    await claim(writer, request)
    return await writes.club(writer, _parse(ClubIn, await request.body()))


@router.patch("/clubs/{row_id}")
async def patch_club(writer: Manager, request: Request, row_id: str) -> ClubOut:
    await claim(writer, request)
    row = await writes.own_row(writer.auth, Club, row_id, lock=True)
    return await writes.club(writer, _parse(ClubPatch, await request.body()), row)


@router.post("/club-memberships", status_code=201)
async def member(writer: Member, request: Request) -> ClubMembershipOut:
    await claim(writer, request)
    return ClubMembershipOut.model_validate(
        await writes.member(writer, _parse(MembershipIn, await request.body())), from_attributes=True
    )


@router.post("/club-memberships/{row_id}/leave")
async def leave(writer: Member, request: Request, row_id: str) -> ClubMembershipOut:
    await claim(writer, request)
    return ClubMembershipOut.model_validate(await writes.leave(writer, row_id), from_attributes=True)


@router.post("/house-points", status_code=201)
async def award(writer: Awarder, request: Request, response: Response) -> HousePointOut:
    key = await claim(writer, request, private=True)
    row_id = f"house-point-{key}"
    cipher = request.app.state.field_cipher
    if idempotency.replay_status(request) is not None:
        row = await writes.own_row(writer.auth, HousePoint, row_id)
        response.status_code = 200
    else:
        row = await writes.award(writer, _parse(PointIn, await request.body()), cipher, row_id)
    return await service.reveal(writer.auth, row, cipher)


@router.post("/event-plan-drafts/{row_id}/decide")
async def decide(writer: Manager, request: Request, row_id: str) -> EventPlanDraftOut:
    await claim(writer, request)
    row = await writes.own_row(writer.auth, EventPlanDraft, row_id, lock=True)
    if row.decision != "pending":
        raise conflict()
    return await writes.decide(writer, row, _parse(DecisionIn, await request.body()))


@router.post("/event-registrations", status_code=201)
async def register(writer: Ticket, request: Request) -> EventRegistrationOut:
    await claim(writer, request)
    return await tickets.register(writer, _parse(RegistrationIn, await request.body()))


@router.post("/event-registrations/{row_id}/cancel")
async def cancel(writer: Ticket, request: Request, row_id: str) -> EventRegistrationOut:
    await claim(writer, request)
    return await tickets.cancel(writer, row_id)


@router.post("/event-registrations/{row_id}/check-in")
async def check_in(writer: Member, request: Request, row_id: str) -> EventRegistrationOut:
    row = await writes.own_row(writer.auth, EventRegistration, row_id, lock=True)
    return await tickets.check_in(writer, row, _parse(CheckIn, await request.body()))
