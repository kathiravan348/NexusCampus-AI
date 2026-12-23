"""M70 guarded write routes and scoped replay."""

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from hashlib import sha256
from typing import Annotated

from fastapi import APIRouter, Depends, Request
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
from nexus.modules.m70 import appeals, giving, ledger, service, writes
from nexus.modules.m70.models import Alumnus, Campaign, Donation, Draft, Event, Fund, Segment
from nexus.modules.m70.outreach_schemas import AppealSendIn, DraftDecision, DraftOut, SegmentDecision, SegmentOut
from nexus.modules.m70.schemas import (
    AlumnusIn,
    AlumnusOut,
    AlumnusPatch,
    AlumnusStatusIn,
    CampaignIn,
    CampaignOut,
    CampaignPatch,
    CampaignStatusIn,
    ConsentIn,
    DonationIn,
    DonationOut,
    EventIn,
    EventOut,
    EventPatch,
    EventStatusIn,
    FundIn,
    FundOut,
    FundPatch,
    RefundEntryIn,
    RefundIn,
)

router = APIRouter(prefix="/api/v1", tags=["m70"])
_HEADER = idempotency.HEADER.lower().encode()


def _guard(permission: str) -> Callable[..., AsyncIterator[Writer]]:
    guard = require(None, "M70")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                if not auth.grants.has(permission):
                    raise forbidden()
                actor = await service.staff_actor(auth)
                if actor is None:
                    raise forbidden()
                await auth.ctx.db.execute(
                    select(func.pg_advisory_xact_lock(func.hashtextextended(f"m70:{auth.ctx.tenant.tenant_id}", 0)))
                )
                yield Writer(auth, permission, actor)
        except SQLAlchemyError:
            raise ApiError(500, "internal", "Could not save the alumni record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manager = Annotated[Writer, Depends(_guard(service.MANAGE), scope="function")]
Giving = Annotated[Writer, Depends(_guard(service.GIVING), scope="function")]


async def claim(writer: Writer, request: Request) -> None:
    key = request.headers.get(idempotency.HEADER, "").strip()
    if not key:
        raise invalid_field("Idempotency-Key")
    ctx = writer.auth.ctx
    scope = ("M70", ctx.tenant.tenant_id, ctx.user_id, request.method, request.url.path, key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))

    async def receive() -> Message:
        return {"type": "http.request", "body": b""}

    scoped = Request({**request.scope, "headers": headers}, receive)
    try:
        await idempotency.claim(ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M70")
    except idempotency.Replay as replay:
        data = replay.body
        if not isinstance(data, dict) or not isinstance(data.get("id"), str):
            raise not_found() from None
        row_id = data["id"]
        path = request.url.path.split("/")[3]
        if path == "alumni":
            row = await service.row_of(writer.auth, Alumnus, row_id)
            if not row.consent_to_contact:
                data["email"] = None
                data["phone"] = None
        elif path == "alumni-events":
            await service.row_of(writer.auth, Event, row_id)
        elif path == "endowment-funds":
            await service.row_of(writer.auth, Fund, row_id)
        elif path == "campaigns":
            await service.row_of(writer.auth, Campaign, row_id)
        elif path == "donations":
            await service.row_of(writer.auth, Donation, row_id)
        elif path == "donor-segments":
            await service.row_of(writer.auth, Segment, row_id)
        elif path == "appeal-drafts":
            await service.row_of(writer.auth, Draft, row_id)
        raise


@router.post("/alumni", status_code=201)
async def add_alumnus(writer: Manager, request: Request) -> AlumnusOut:
    await claim(writer, request)
    return await writes.add_alumnus(writer, _parse(AlumnusIn, await request.body()))


@router.patch("/alumni/{row_id}")
async def patch_alumnus(writer: Manager, request: Request, row_id: str) -> AlumnusOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Alumnus, row_id)
    return await writes.patch_alumnus(writer, row, _parse(AlumnusPatch, await request.body()))


@router.post("/alumni/{row_id}/consent")
async def consent(writer: Manager, request: Request, row_id: str) -> AlumnusOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Alumnus, row_id)
    return await writes.consent(writer, row, _parse(ConsentIn, await request.body()))


@router.post("/alumni/{row_id}/status")
async def alumnus_status(writer: Manager, request: Request, row_id: str) -> AlumnusOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Alumnus, row_id)
    return await writes.alumnus_status(writer, row, _parse(AlumnusStatusIn, await request.body()))


@router.post("/alumni-events", status_code=201)
async def add_event(writer: Manager, request: Request) -> EventOut:
    await claim(writer, request)
    return await writes.add_event(writer, _parse(EventIn, await request.body()))


@router.patch("/alumni-events/{row_id}")
async def patch_event(writer: Manager, request: Request, row_id: str) -> EventOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Event, row_id)
    if row.status not in ("draft", "published"):
        raise conflict()
    return await writes.patch_event(writer, row, _parse(EventPatch, await request.body()))


@router.post("/alumni-events/{row_id}/status")
async def event_status(writer: Manager, request: Request, row_id: str) -> EventOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Event, row_id)
    return await writes.event_status(writer, row, _parse(EventStatusIn, await request.body()))


@router.post("/endowment-funds", status_code=201)
async def add_fund(writer: Giving, request: Request) -> FundOut:
    await claim(writer, request)
    return await giving.add_fund(writer, _parse(FundIn, await request.body()))


@router.patch("/endowment-funds/{row_id}")
async def patch_fund(writer: Giving, request: Request, row_id: str) -> FundOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Fund, row_id)
    return await giving.patch_fund(writer, row, _parse(FundPatch, await request.body()))


@router.post("/campaigns", status_code=201)
async def add_campaign(writer: Giving, request: Request) -> CampaignOut:
    await claim(writer, request)
    return await giving.add_campaign(writer, _parse(CampaignIn, await request.body()))


@router.patch("/campaigns/{row_id}")
async def patch_campaign(writer: Giving, request: Request, row_id: str) -> CampaignOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Campaign, row_id)
    if row.status != "draft":
        raise conflict()
    return await giving.patch_campaign(writer, row, _parse(CampaignPatch, await request.body()))


@router.post("/campaigns/{row_id}/status")
async def campaign_status(writer: Giving, request: Request, row_id: str) -> CampaignOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Campaign, row_id)
    return await giving.campaign_status(writer, row, _parse(CampaignStatusIn, await request.body()))


@router.post("/donations", status_code=201)
async def record_donation(writer: Giving, request: Request) -> DonationOut:
    await claim(writer, request)
    return await giving.record_donation(writer, _parse(DonationIn, await request.body()))


@router.post("/donations/{row_id}/refund")
async def refund(writer: Giving, request: Request, row_id: str) -> DonationOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Donation, row_id)
    if row.refunded_at is not None:
        raise conflict()
    _parse(RefundIn, await request.body())
    return await giving.refund(writer, row)


@router.post("/donations/{row_id}/refund-entry")
async def refund_entry(writer: Giving, request: Request, row_id: str) -> DonationOut:
    ledger.may_post(writer)
    await claim(writer, request)
    row = await service.row_of(writer.auth, Donation, row_id)
    return await ledger.post_refund(writer, row, _parse(RefundEntryIn, await request.body()))


@router.post("/donor-segments/{row_id}/decide")
async def decide_segment(writer: Giving, request: Request, row_id: str) -> SegmentOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Segment, row_id)
    if row.decision != "pending":
        raise conflict()
    return await giving.decide_segment(writer, row, _parse(SegmentDecision, await request.body()))


@router.post("/appeal-drafts/{row_id}/decide")
async def decide_draft(writer: Giving, request: Request, row_id: str) -> DraftOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Draft, row_id)
    if row.decision != "pending":
        raise conflict()
    return await giving.decide_draft(writer, row, _parse(DraftDecision, await request.body()))


@router.post("/appeal-drafts/{row_id}/send")
async def send_appeal(writer: Giving, request: Request, row_id: str) -> DraftOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Draft, row_id)
    return await appeals.send(writer, row, _parse(AppealSendIn, await request.body()))
