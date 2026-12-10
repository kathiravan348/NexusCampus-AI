"""Authorize cover writes before claiming their replay keys."""

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import APIRouter, Depends, Request

from nexus.core import idempotency
from nexus.core.permissions import guard_of, require
from nexus.modules.m47.service import forbidden, own_active_staff, require_key
from nexus.modules.m51 import service, writes
from nexus.modules.m51.models import CoverAssignment, CoverProposal
from nexus.modules.m51.schemas import CoverAssignmentOut, CoverProposalOut

router = APIRouter(prefix="/api/v1", tags=["m51"])


def _guard(permission: str | None) -> Callable[..., AsyncIterator[writes.Writer]]:
    guard = require(permission, "M51")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[writes.Writer]:
        # The base guard handles session, CSRF and entitlement checks. Delay replay until
        # after the staff profile and the route's resource access have been checked.
        header = idempotency.HEADER.lower().encode()
        scope = {
            **request.scope,
            "headers": [(name, value) for name, value in request.scope["headers"] if name != header],
        }
        async with transaction(Request(scope, request.receive)) as auth:
            if not (auth.grants.has(service.READ) or auth.grants.has(service.MANAGE)):
                raise forbidden()
            yield writes.Writer(auth, await own_active_staff(auth))

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manage = Annotated[writes.Writer, Depends(_guard(service.MANAGE), scope="function")]
Read = Annotated[writes.Writer, Depends(_guard(None), scope="function")]


async def _claim(writer: writes.Writer, request: Request) -> None:
    require_key(request.headers.get(idempotency.HEADER))
    ctx = writer.auth.ctx
    await idempotency.claim(ctx.db, request, ctx.tenant.tenant_id, ctx.user_id, module="M51")


@router.post("/cover-proposals/{proposal_id}/accept")
async def accept(writer: Manage, request: Request, proposal_id: str) -> CoverProposalOut:
    proposal = await writer.row(CoverProposal, proposal_id)
    await _claim(writer, request)
    return await writes.decide_proposal(writer, proposal, override_body=None)


@router.post("/cover-proposals/{proposal_id}/override")
async def override(writer: Manage, request: Request, proposal_id: str) -> CoverProposalOut:
    proposal = await writer.row(CoverProposal, proposal_id)
    await _claim(writer, request)
    return await writes.decide_proposal(writer, proposal, override_body=await request.body())


@router.post("/cover-assignments", status_code=201)
async def manual_assign(writer: Manage, request: Request) -> CoverAssignmentOut:
    await _claim(writer, request)
    return await writes.manual_assign(writer, await request.body())


@router.post("/cover-assignments/{assignment_id}/notify")
async def notify(writer: Manage, request: Request, assignment_id: str) -> CoverAssignmentOut:
    row = await writer.row(CoverAssignment, assignment_id)
    await _claim(writer, request)
    return await writes.update_assignment(writer, row, "notify")


@router.post("/cover-assignments/{assignment_id}/cancel")
async def cancel(writer: Manage, request: Request, assignment_id: str) -> CoverAssignmentOut:
    row = await writer.row(CoverAssignment, assignment_id)
    await _claim(writer, request)
    return await writes.update_assignment(writer, row, "cancel")


@router.post("/cover-assignments/{assignment_id}/done")
async def done(writer: Read, request: Request, assignment_id: str) -> CoverAssignmentOut:
    row = await writer.row(CoverAssignment, assignment_id)
    writer.check_assignment_owner(row)
    await _claim(writer, request)
    return await writes.update_assignment(writer, row, "done")
