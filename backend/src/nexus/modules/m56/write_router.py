"""M56 write routes and guard ordering."""

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import date
from hashlib import sha256
from typing import Annotated, Literal, Self

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BeforeValidator, Field, model_validator
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import guard_of, require
from nexus.modules.m47.service import conflict, forbidden, own_active_staff, parse
from nexus.modules.m56 import card_writes, service, writes
from nexus.modules.m56.models import CampusCard, Wallet
from nexus.modules.m56.schemas import (
    AccessTapOut,
    CampusCardOut,
    SpendingLimitOut,
    TopUpOut,
    WalletBulkOpenResult,
    WalletEntryOut,
    WalletOut,
)
from nexus.modules.m60.write_router import ClientId, RecordId, UtcInstant, WriteInput, _trimmed

router = APIRouter(prefix="/api/v1", tags=["m56"])
_HEADER = idempotency.HEADER.lower().encode()
type MinorUnits = Annotated[int, Field(ge=-9007199254740991, le=9007199254740991)]
type NonNegative = Annotated[int, Field(ge=0, le=9007199254740991)]


class TopUpIn(WriteInput):
    amount: Annotated[int, Field(ge=1, le=10000000)]
    currency: Annotated[str, Field(pattern=r"^[A-Z]{3}$")]
    provider: Annotated[str, BeforeValidator(_trimmed(40))]
    provider_reference: Annotated[str, BeforeValidator(_trimmed(100))]


class LimitIn(WriteInput):
    daily_limit: NonNegative | None
    weekly_limit: NonNegative | None
    blocked_categories: Annotated[list[Literal["canteen", "store", "trips", "events", "other"]], Field(max_length=5)]

    @model_validator(mode="after")
    def rules(self) -> Self:
        if self.daily_limit is not None and self.weekly_limit is not None and self.daily_limit > self.weekly_limit:
            raise writes.invalid_field("dailyLimit")
        if len(set(self.blocked_categories)) != len(self.blocked_categories):
            raise writes.invalid_field("blockedCategories")
        return self


class StatusIn(WriteInput):
    status: Literal["active", "frozen"]


class WalletOpenIn(WriteInput):
    holder_kind: Literal["learner", "staff"]
    holder_ref_id: RecordId
    currency: Annotated[str, Field(pattern=r"^[A-Z]{3}$")]
    low_balance_alert: NonNegative | None


class WalletBulkOpenIn(WriteInput):
    holder_kind: Literal["learner", "staff"]
    currency: Annotated[str, Field(pattern=r"^[A-Z]{3}$")]
    holder_ref_ids: Annotated[list[RecordId], Field(min_length=1, max_length=200)]

    @model_validator(mode="after")
    def rules(self) -> Self:
        if len(set(self.holder_ref_ids)) != len(self.holder_ref_ids):
            raise writes.invalid_field("holderRefIds")
        return self


class CardReplaceIn(WriteInput):
    card_number_last4: Annotated[str, Field(min_length=4, max_length=4, pattern=r"^[0-9]{4}$")]
    form: Literal["physical", "virtual"]
    expires_on: date | None


class CardIssueIn(CardReplaceIn):
    holder_kind: Literal["learner", "staff"]
    holder_ref_id: RecordId


class EntryIn(WriteInput):
    kind: Literal["adjustment", "refund", "reversal"]
    amount: MinorUnits
    reverses_entry_id: RecordId | None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if self.amount == 0 or (self.kind == "refund" and self.amount < 0):
            raise writes.invalid_field("amount")
        if (self.kind == "reversal") != (self.reverses_entry_id is not None):
            raise writes.invalid_field("reversesEntryId")
        return self


class TapIn(WriteInput):
    card_id: RecordId
    reader_id: RecordId
    at: UtcInstant
    result: Literal["granted", "denied"]
    denied_reason: Literal["card_blocked", "out_of_hours", "not_permitted", "unknown_card"] | None
    client_id: ClientId
    device_id: RecordId

    @model_validator(mode="after")
    def rules(self) -> Self:
        if (self.result == "denied") != (self.denied_reason is not None):
            raise writes.invalid_field("deniedReason")
        return self


def _guard(*permissions: str) -> Callable[..., AsyncIterator[writes.Writer]]:
    guard = require(permissions[0] if len(permissions) == 1 else None, "M56")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[writes.Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                permission = next((p for p in permissions if auth.grants.has(p)), None)
                if permission is None:
                    raise forbidden()
                staff_id = await own_active_staff(auth) if permission == service.MANAGE else None
                yield writes.Writer(auth, permission, staff_id)
        except SQLAlchemyError:
            raise ApiError(500, "internal", "Could not save the wallet record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manager = Annotated[writes.Writer, Depends(_guard(service.MANAGE), scope="function")]
Topper = Annotated[writes.Writer, Depends(_guard(service.TOPUP), scope="function")]
Limiter = Annotated[writes.Writer, Depends(_guard(service.LIMIT), scope="function")]
Reporter = Annotated[writes.Writer, Depends(_guard(service.MANAGE, service.READ), scope="function")]


async def _claim(writer: writes.Writer, request: Request) -> None:
    raw_key = request.headers.get(idempotency.HEADER, "").strip()
    if not raw_key:
        raise writes.invalid_field("Idempotency-Key")
    idempotency.check_key(raw_key)
    ctx = writer.auth.ctx
    scope = ("M56", ctx.tenant.tenant_id, ctx.user_id, request.method, request.url.path, raw_key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    scoped = Request({**request.scope, "headers": headers}, receive)
    await idempotency.claim(ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M56")


@router.post("/wallets", status_code=201)
async def open_wallet(writer: Manager, request: Request) -> WalletOut:
    await _claim(writer, request)
    row = await writes.open_wallet(writer, parse(WalletOpenIn, await request.body()))
    return await service.wallet_out(writer.auth, row)


@router.post("/wallets/bulk-open", status_code=201)
async def bulk_open(writer: Manager, request: Request) -> WalletBulkOpenResult:
    await _claim(writer, request)
    opened, skipped = await writes.bulk_open(writer, parse(WalletBulkOpenIn, await request.body()))
    return WalletBulkOpenResult(
        opened=[await service.wallet_out(writer.auth, row) for row in opened],
        skipped_holder_ref_ids=skipped,
    )


@router.post("/wallets/{wallet_id}/top-ups", status_code=201)
async def top_up(writer: Topper, request: Request, wallet_id: str) -> TopUpOut:
    wallet = await service.held(writer.auth, Wallet, wallet_id, lock=True)
    await _claim(writer, request)
    row = await writes.top_up(writer, wallet, parse(TopUpIn, await request.body()))
    return TopUpOut.model_validate(row, from_attributes=True)


@router.put("/wallets/{wallet_id}/spending-limit")
async def limit(writer: Limiter, request: Request, wallet_id: str) -> SpendingLimitOut:
    wallet = await service.held(writer.auth, Wallet, wallet_id, lock=True)
    await _claim(writer, request)
    if wallet.holder_kind != "learner":
        raise forbidden()
    row = await writes.set_limit(writer, wallet, parse(LimitIn, await request.body()))
    return SpendingLimitOut.model_validate(row, from_attributes=True)


@router.patch("/wallets/{wallet_id}")
async def status(writer: Manager, request: Request, wallet_id: str) -> WalletOut:
    wallet = await service.held(writer.auth, Wallet, wallet_id, lock=True)
    await _claim(writer, request)
    if wallet.status == "closed":
        raise conflict()
    await writes.set_status(writer, wallet, parse(StatusIn, await request.body()).status)
    return await service.wallet_out(writer.auth, wallet)


@router.post("/wallets/{wallet_id}/entries", status_code=201)
async def entry(writer: Manager, request: Request, wallet_id: str) -> WalletEntryOut:
    wallet = await service.held(writer.auth, Wallet, wallet_id, lock=True)
    await _claim(writer, request)
    row = await writes.add_entry(writer, wallet, parse(EntryIn, await request.body()))
    return WalletEntryOut.model_validate(row, from_attributes=True)


@router.post("/campus-cards", status_code=201)
async def issue_card(writer: Manager, request: Request) -> CampusCardOut:
    await _claim(writer, request)
    row = await card_writes.issue_card(writer, parse(CardIssueIn, await request.body()))
    return CampusCardOut.model_validate(row, from_attributes=True)


@router.post("/campus-cards/{card_id}/replace", status_code=201)
async def replace_card(writer: Manager, request: Request, card_id: str) -> CampusCardOut:
    card = await service.held(writer.auth, CampusCard, card_id, lock=True)
    await _claim(writer, request)
    row = await card_writes.replace_card(writer, card, parse(CardReplaceIn, await request.body()))
    return CampusCardOut.model_validate(row, from_attributes=True)


@router.post("/campus-cards/{card_id}/report-lost")
async def report_lost(writer: Reporter, request: Request, card_id: str) -> CampusCardOut:
    card = await service.held(writer.auth, CampusCard, card_id, lock=True)
    if card.holder_kind == "staff" and writer.staff_id is None:
        await own_active_staff(writer.auth)
    await _claim(writer, request)
    row = await card_writes.change_card(writer, card, "lost")
    return CampusCardOut.model_validate(row, from_attributes=True)


@router.post("/campus-cards/{card_id}/block")
async def block(writer: Manager, request: Request, card_id: str) -> CampusCardOut:
    card = await service.held(writer.auth, CampusCard, card_id, lock=True)
    await _claim(writer, request)
    row = await card_writes.change_card(writer, card, "blocked")
    return CampusCardOut.model_validate(row, from_attributes=True)


@router.post("/access-taps", status_code=201)
async def tap(writer: Manager, request: Request, response: Response) -> AccessTapOut:
    row, created = await card_writes.tap(writer, parse(TapIn, await request.body()))
    if not created:
        response.status_code = 200
    return AccessTapOut.model_validate(row, from_attributes=True)
