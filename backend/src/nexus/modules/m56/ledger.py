"""Reusable wallet posting, under the caller's wallet row lock."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import Date, cast, func, select

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.modules.m01.models import Institution
from nexus.modules.m47.service import conflict
from nexus.modules.m56 import service
from nexus.modules.m56.models import SpendingLimit, Wallet, WalletEntry
from nexus.modules.m61.service import tenant_date

if TYPE_CHECKING:
    from nexus.modules.m56.writes import Writer


def limit_conflict(reason: str) -> ApiError:
    return ApiError(
        409,
        "conflict",
        "The record is not in a state that allows this.",
        [ApiErrorDetail(path="spending_limit", message=reason)],
    )


async def check_limit(writer: Writer, wallet: Wallet, category: str, amount: int, at: datetime) -> None:
    """Check purchase limits while the caller holds the wallet row lock."""
    auth = writer.auth
    db = auth.ctx.db
    limit = await db.scalar(
        select(SpendingLimit).where(SpendingLimit.tenant_id == wallet.tenant_id, SpendingLimit.wallet_id == wallet.id)
    )
    if limit is None:
        return
    if category in limit.blocked_categories:
        raise limit_conflict("blocked")
    if limit.daily_limit is None and limit.weekly_limit is None:
        return

    day = await tenant_date(auth, at)
    monday = day - timedelta(days=day.weekday())
    zone = select(Institution.time_zone).order_by(Institution.id).limit(1).scalar_subquery()
    entry_day = cast(func.timezone(zone, WalletEntry.at), Date)
    rows = await db.execute(
        select(entry_day, func.sum(-WalletEntry.amount))
        .where(
            WalletEntry.tenant_id == wallet.tenant_id,
            WalletEntry.wallet_id == wallet.id,
            WalletEntry.kind.in_(("purchase", "refund")),
            entry_day >= monday,
            entry_day < monday + timedelta(days=7),
        )
        .group_by(entry_day)
    )
    spent = {entry_date: int(total) for entry_date, total in rows}
    if limit.daily_limit is not None and max(0, spent.get(day, 0)) + amount > limit.daily_limit:
        raise limit_conflict("daily")
    if limit.weekly_limit is not None and max(0, sum(spent.values())) + amount > limit.weekly_limit:
        raise limit_conflict("weekly")


async def post_entry(
    writer: Writer,
    wallet: Wallet,
    kind: str,
    amount: int,
    *,
    source: tuple[str, str] | None = None,
    reverses: str | None = None,
    recorder: str | None = None,
    client_id: UUID | None = None,
    device_id: str | None = None,
    currency: str | None = None,
    at: datetime | None = None,
) -> WalletEntry:
    balance_after = await service.balance(writer.auth, wallet) + amount
    if (
        (currency is not None and currency != wallet.currency)
        or wallet.tenant_id != writer.auth.ctx.tenant.tenant_id
        or balance_after < 0
        or balance_after > 9007199254740991
        or amount == 0
        or abs(amount) > 9007199254740991
        or kind not in ("top_up", "purchase", "refund", "reversal", "adjustment", "transfer_in", "transfer_out")
        or (source is not None and source[0] not in ("M54", "M55", "M56", "M64", "M66"))
        or (wallet.status != "active" and (amount < 0 or kind == "top_up"))
        or (kind in ("top_up", "refund", "transfer_in") and amount < 0)
        or (kind in ("purchase", "transfer_out") and amount > 0)
        or ((kind == "reversal") != (reverses is not None))
    ):
        raise conflict()
    now = datetime.now(UTC)
    row = WalletEntry(
        id=f"wallet-entry-{uuid4()}",
        tenant_id=wallet.tenant_id,
        wallet_id=wallet.id,
        kind=kind,
        amount=amount,
        currency=wallet.currency,
        balance_after=balance_after,
        source_module=source[0] if source else None,
        source_ref_id=source[1] if source else None,
        reverses_entry_id=reverses,
        at=at if at is not None else now,
        recorded_by_staff_profile_id=recorder,
        client_id=client_id,
        device_id=device_id,
    )
    writer.auth.ctx.db.add(row)
    wallet.updated_at = now
    await writer.auth.ctx.db.flush()
    return row
