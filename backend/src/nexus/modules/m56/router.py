"""M56 wallet reads."""

from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy import Select, func, select

from nexus.core.bodies import parse_body
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.core.search import WantedIds
from nexus.modules.m47.service import not_found, read_page
from nexus.modules.m56 import service
from nexus.modules.m56.models import AccessTap, CampusCard, SpendingLimit, TopUp, Wallet, WalletEntry
from nexus.modules.m56.schemas import (
    AccessTapOut,
    CampusCardOut,
    CampusCardSearchIn,
    SpendingLimitOut,
    TopUpOut,
    WalletEntryOut,
    WalletOut,
    WalletSearchIn,
)

router = APIRouter(prefix="/api/v1", tags=["m56"])
Read = Annotated[Authorized, Depends(require(service.READ, "M56"), scope="function")]
Manage = Annotated[Authorized, Depends(require(service.MANAGE, "M56"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
Holder = Annotated[str | None, Query(alias="holderKind")]


@router.get("/campus-cards")
async def campus_cards(
    auth: Read, page: Paging, ids: WantedIds, holder_kind: Holder = None, status: str | None = None
) -> Page[CampusCardOut]:
    holder_kind = service.filter_value(holder_kind, "holderKind", ("learner", "staff"))
    status = service.filter_value(status, "status", ("active", "lost", "blocked", "expired"))
    stmt = service.visible(auth, CampusCard).order_by(CampusCard.issued_on.desc(), CampusCard.id)
    if ids is not None:
        stmt = stmt.where(CampusCard.id.in_(ids))
    if holder_kind is not None:
        stmt = stmt.where(CampusCard.holder_kind == holder_kind)
    if status is not None:
        stmt = stmt.where(CampusCard.status == status)
    return await read_page(auth, stmt, CampusCardOut, page)


@router.post("/campus-cards/search")
async def search_cards(auth: Read, body: Annotated[Any, Body()]) -> Page[CampusCardOut]:
    """Cards by their last 4 digits; a `POST`, so that no digits of a card stand in an address or a log."""
    wanted = parse_body(CampusCardSearchIn, body)
    stmt = (
        service.visible(auth, CampusCard)
        .where(CampusCard.card_number_last4 == wanted.card_number_last4)
        .order_by(CampusCard.issued_on.desc(), CampusCard.id)
    )
    if wanted.status is not None:
        stmt = stmt.where(CampusCard.status == wanted.status)
    return await read_page(auth, stmt, CampusCardOut, wanted.paging)


def _card_in_use() -> Select[str]:
    """The active card of a wallet's holder."""
    return select(CampusCard.id).where(
        CampusCard.tenant_id == Wallet.tenant_id,
        CampusCard.holder_kind == Wallet.holder_kind,
        CampusCard.holder_ref_id == Wallet.holder_ref_id,
        CampusCard.status == "active",
    )


async def _wallet_page(auth: Authorized, stmt: Select[Wallet], page: PageQuery) -> Page[WalletOut]:
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(stmt.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(stmt.limit(page.page_size).offset(page.offset))
    return Page.of([await service.wallet_out(auth, row) for row in rows], total, page)


@router.get("/wallets")
async def wallets(
    auth: Read,
    page: Paging,
    holder_kind: Holder = None,
    status: str | None = None,
    without_card: Annotated[str | None, Query(alias="withoutCard")] = None,
) -> Page[WalletOut]:
    """`withoutCard=true`: only wallets whose holder has no card in use."""
    holder_kind = service.filter_value(holder_kind, "holderKind", ("learner", "staff"))
    status = service.filter_value(status, "status", ("active", "frozen", "closed"))
    without_card = service.filter_value(without_card, "withoutCard", ("true", "false"))
    stmt = service.visible(auth, Wallet).order_by(Wallet.updated_at.desc(), Wallet.id)
    if holder_kind is not None:
        stmt = stmt.where(Wallet.holder_kind == holder_kind)
    if status is not None:
        stmt = stmt.where(Wallet.status == status)
    if without_card == "true":
        stmt = stmt.where(~_card_in_use().exists())
    return await _wallet_page(auth, stmt, page)


@router.post("/wallets/search")
async def search_wallets(auth: Read, body: Annotated[Any, Body()]) -> Page[WalletOut]:
    """Wallets whose holder has an active card ending in these digits; a `POST` like the search for cards."""
    wanted = parse_body(WalletSearchIn, body)
    card = _card_in_use().where(CampusCard.card_number_last4 == wanted.card_number_last4)
    stmt = service.visible(auth, Wallet).where(card.exists()).order_by(Wallet.updated_at.desc(), Wallet.id)
    if wanted.status is not None:
        stmt = stmt.where(Wallet.status == wanted.status)
    return await _wallet_page(auth, stmt, wanted.paging)


@router.get("/wallets/{wallet_id}")
async def wallet(auth: Read, wallet_id: str) -> WalletOut:
    return await service.wallet_out(auth, await service.held(auth, Wallet, wallet_id))


@router.get("/wallets/{wallet_id}/entries")
async def entries(auth: Read, wallet_id: str, page: Paging, kind: str | None = None) -> Page[WalletEntryOut]:
    await service.held(auth, Wallet, wallet_id)
    kind = service.filter_value(
        kind, "kind", ("top_up", "purchase", "refund", "reversal", "adjustment", "transfer_in", "transfer_out")
    )
    stmt = (
        select(WalletEntry)
        .where(WalletEntry.wallet_id == wallet_id)
        .order_by(WalletEntry.at.desc(), WalletEntry.seq.desc())
    )
    if kind is not None:
        stmt = stmt.where(WalletEntry.kind == kind)
    return await read_page(auth, stmt, WalletEntryOut, page)


@router.get("/wallets/{wallet_id}/top-ups")
async def top_ups(auth: Read, wallet_id: str, page: Paging, status: str | None = None) -> Page[TopUpOut]:
    await service.held(auth, Wallet, wallet_id)
    status = service.filter_value(status, "status", ("pending", "succeeded", "failed", "refunded"))
    stmt = select(TopUp).where(TopUp.wallet_id == wallet_id).order_by(TopUp.created_at.desc(), TopUp.id)
    if status is not None:
        stmt = stmt.where(TopUp.status == status)
    return await read_page(auth, stmt, TopUpOut, page)


@router.get("/wallets/{wallet_id}/spending-limit")
async def spending_limit(auth: Read, wallet_id: str) -> SpendingLimitOut:
    await service.held(auth, Wallet, wallet_id)
    row = await auth.ctx.db.scalar(select(SpendingLimit).where(SpendingLimit.wallet_id == wallet_id))
    if row is None:
        raise not_found()
    return SpendingLimitOut.model_validate(row, from_attributes=True)


@router.get("/access-taps")
async def taps(
    auth: Manage,
    page: Paging,
    card_id: Annotated[str | None, Query(alias="cardId")] = None,
    result: str | None = None,
) -> Page[AccessTapOut]:
    card_id = service.filter_value(card_id, "cardId")
    result = service.filter_value(result, "result", ("granted", "denied"))
    stmt = select(AccessTap).order_by(AccessTap.at.desc(), AccessTap.id)
    if card_id is not None:
        await service.held(auth, CampusCard, card_id)
        stmt = stmt.where(AccessTap.card_id == card_id)
    if result is not None:
        stmt = stmt.where(AccessTap.result == result)
    return await read_page(auth, stmt, AccessTapOut, page)
