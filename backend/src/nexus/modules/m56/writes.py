"""M56 wallet writes and metadata-only audit."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.permissions import Authorized
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m47.service import conflict, forbidden
from nexus.modules.m56.ledger import post_entry
from nexus.modules.m56.models import SpendingLimit, TopUp, Wallet, WalletEntry
from nexus.modules.m60.writes import _constraint_name
from nexus.modules.m60.writes import invalid_field as invalid_field

if TYPE_CHECKING:
    from nexus.modules.m56.write_router import EntryIn, LimitIn, TopUpIn, WalletBulkOpenIn, WalletOpenIn


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    permission: str
    staff_id: str | None

    async def audit(self, target: str, row_id: str, *fields: str) -> None:
        ctx = self.auth.ctx
        await ctx.db.flush()
        await record_audit(
            ctx.db,
            ctx.tenant,
            AuditInput(
                action=self.permission,
                actor_kind="user",
                actor_id=ctx.user_id,
                target_type=target,
                target_id=row_id,
                changes=changes(*fields),
            ),
        )


async def _lock_holders(writer: Writer, kind: str, ids: list[str], currency: str, field: str) -> set[str]:
    ctx = writer.auth.ctx
    tenant = ctx.tenant.tenant_id
    for holder in sorted(ids):
        scope = f"m56-wallet:{tenant}:{holder}:{currency}"
        await ctx.db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(scope, 0))))
    valid = set(
        await ctx.db.scalars(
            select(RoleProfile.id).where(
                RoleProfile.tenant_id == tenant,
                RoleProfile.id.in_(ids),
                RoleProfile.kind == kind,
                RoleProfile.status == "active",
            )
        )
    )
    if valid != set(ids):
        raise invalid_field(field)
    return set(
        await ctx.db.scalars(
            select(Wallet.holder_ref_id).where(
                Wallet.tenant_id == tenant,
                Wallet.holder_kind == kind,
                Wallet.holder_ref_id.in_(ids),
                Wallet.currency == currency,
            )
        )
    )


async def _new_wallet(writer: Writer, kind: str, holder: str, currency: str, alert: int | None) -> Wallet:
    row = Wallet(
        id=f"wallet-{uuid4()}",
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        holder_kind=kind,
        holder_ref_id=holder,
        currency=currency,
        low_balance_alert=alert,
        status="active",
        updated_at=datetime.now(UTC),
    )
    db = writer.auth.ctx.db
    try:
        async with db.begin_nested():
            db.add(row)
            await writer.audit(
                "wallet", row.id, "id", "holderKind", "holderRefId", "currency", "status", "lowBalanceAlert"
            )
    except IntegrityError as exc:
        if _constraint_name(exc) == "uq_wallets_tenant_holder_currency":
            raise conflict() from None
        raise
    return row


async def open_wallet(writer: Writer, data: WalletOpenIn) -> Wallet:
    existing = await _lock_holders(writer, data.holder_kind, [data.holder_ref_id], data.currency, "holderRefId")
    if existing:
        raise conflict()
    return await _new_wallet(writer, data.holder_kind, data.holder_ref_id, data.currency, data.low_balance_alert)


async def bulk_open(writer: Writer, data: WalletBulkOpenIn) -> tuple[list[Wallet], list[str]]:
    existing = await _lock_holders(writer, data.holder_kind, data.holder_ref_ids, data.currency, "holderRefIds")
    opened = []
    skipped = []
    for holder in data.holder_ref_ids:
        if holder in existing:
            skipped.append(holder)
        else:
            opened.append(await _new_wallet(writer, data.holder_kind, holder, data.currency, None))
    return opened, skipped


async def top_up(writer: Writer, wallet: Wallet, data: TopUpIn) -> TopUp:
    if data.currency != wallet.currency:
        raise invalid_field("currency")
    row_id = f"top-up-{uuid4()}"
    entry = await post_entry(writer, wallet, "top_up", data.amount, source=("M56", row_id))
    row = TopUp(
        id=row_id,
        tenant_id=wallet.tenant_id,
        wallet_id=wallet.id,
        payer_person_id=writer.auth.ctx.person_id,
        status="succeeded",
        wallet_entry_id=entry.id,
        created_at=entry.at,
        updated_at=entry.at,
        **data.model_dump(),
    )
    writer.auth.ctx.db.add(row)
    await writer.audit(
        "topUp",
        row.id,
        "id",
        "tenantId",
        "walletId",
        "amount",
        "currency",
        "payerPersonId",
        "provider",
        "providerReference",
        "status",
        "walletEntryId",
        "createdAt",
        "updatedAt",
    )
    return row


async def set_limit(writer: Writer, wallet: Wallet, data: LimitIn) -> SpendingLimit:
    if wallet.holder_kind != "learner":
        raise forbidden()
    ctx = writer.auth.ctx
    row = await ctx.db.scalar(select(SpendingLimit).where(SpendingLimit.wallet_id == wallet.id))
    if row is None:
        row = SpendingLimit(
            id=f"spending-limit-{uuid4()}", tenant_id=wallet.tenant_id, wallet_id=wallet.id, currency=wallet.currency
        )
        ctx.db.add(row)
    row.daily_limit = data.daily_limit
    row.weekly_limit = data.weekly_limit
    row.blocked_categories = list(data.blocked_categories)
    row.set_by_guardian_person_id = ctx.person_id
    row.updated_at = datetime.now(UTC)
    await writer.audit(
        "spendingLimit",
        row.id,
        "id",
        "tenantId",
        "walletId",
        "setByGuardianPersonId",
        "dailyLimit",
        "weeklyLimit",
        "currency",
        "blockedCategories",
        "updatedAt",
    )
    return row


async def set_status(writer: Writer, wallet: Wallet, status: str) -> None:
    if wallet.status == "closed":
        raise conflict()
    wallet.status = status
    wallet.updated_at = datetime.now(UTC)
    await writer.audit("wallet", wallet.id, "status", "updatedAt")


async def add_entry(writer: Writer, wallet: Wallet, data: EntryIn) -> WalletEntry:
    db = writer.auth.ctx.db
    if data.reverses_entry_id is not None:
        original = await db.scalar(
            select(WalletEntry).where(WalletEntry.id == data.reverses_entry_id, WalletEntry.wallet_id == wallet.id)
        )
        if original is None:
            raise invalid_field("reversesEntryId")
        if await db.scalar(select(WalletEntry.id).where(WalletEntry.reverses_entry_id == original.id)) is not None:
            raise conflict()
        if data.amount != -original.amount:
            raise invalid_field("amount")
    row = await post_entry(
        writer, wallet, data.kind, data.amount, reverses=data.reverses_entry_id, recorder=writer.staff_id
    )
    await writer.audit(
        "walletEntry",
        row.id,
        "id",
        "tenantId",
        "walletId",
        "kind",
        "amount",
        "currency",
        "balanceAfter",
        "sourceModule",
        "sourceRefId",
        "reversesEntryId",
        "at",
        "recordedByStaffProfileId",
        "clientId",
        "deviceId",
    )
    return row
