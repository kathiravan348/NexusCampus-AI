"""Append-only till recording and spending-limit enforcement."""

from datetime import datetime, time, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

from pydantic.alias_generators import to_camel
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m01.models import Campus, Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m54 import service
from nexus.modules.m54.models import MealPlan, PosSale, PosSaleLine
from nexus.modules.m54.schemas import PosSaleIn, PosSaleOut
from nexus.modules.m56.ledger import post_entry
from nexus.modules.m56.models import SpendingLimit, Wallet, WalletEntry
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.writes import _constraint_name
from nexus.modules.m61.service import tenant_date


async def check_limit(writer: Writer, wallet: Wallet, data: PosSaleIn) -> None:
    auth = writer.auth
    limit = await auth.ctx.db.scalar(select(SpendingLimit).where(SpendingLimit.wallet_id == wallet.id))
    if limit is None:
        return
    zone_name = await auth.ctx.db.scalar(select(Institution.time_zone).order_by(Institution.id).limit(1))
    if zone_name is None:
        raise forbidden()
    zone = ZoneInfo(zone_name)
    day = data.at.astimezone(zone).date()
    monday = day - timedelta(days=day.weekday())
    start = datetime.combine(monday, time.min, zone)
    end = datetime.combine(monday + timedelta(days=7), time.min, zone)
    daily = weekly = data.total
    entries = await auth.ctx.db.execute(
        select(WalletEntry.at, WalletEntry.amount).where(
            WalletEntry.wallet_id == wallet.id,
            WalletEntry.kind == "purchase",
            WalletEntry.at >= start,
            WalletEntry.at < end,
        )
    )
    for instant, amount in entries:
        entry_day = instant.astimezone(zone).date()
        if entry_day == day:
            daily -= amount
        weekly -= amount
    if (
        "canteen" in limit.blocked_categories
        or (limit.daily_limit is not None and daily > limit.daily_limit)
        or (limit.weekly_limit is not None and weekly > limit.weekly_limit)
    ):
        raise conflict()


async def wallet_posting(writer: Writer, data: PosSaleIn, row_id: str) -> str:
    if data.buyer_ref_id is None:
        raise conflict()
    wallet = await writer.auth.ctx.db.scalar(
        select(Wallet)
        .where(
            Wallet.holder_kind == data.buyer_kind,
            Wallet.holder_ref_id == data.buyer_ref_id,
            Wallet.currency == data.currency,
        )
        .with_for_update()
    )
    if wallet is None:
        raise not_found()
    await check_limit(writer, wallet, data)
    entry = await post_entry(
        writer,
        wallet,
        "purchase",
        -data.total,
        source=("M54", row_id),
        recorder=writer.staff_id,
        client_id=data.client_id,
        device_id=data.device_id,
        currency=data.currency,
        at=data.at,
    )
    return entry.id


async def sell(writer: Writer, data: PosSaleIn, cipher: FieldCipher) -> tuple[PosSale, bool]:
    auth = writer.auth
    ctx = auth.ctx
    scope = f"m54:{ctx.tenant.tenant_id}:{data.client_id}"
    await ctx.db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(scope, 0))))

    async def saved() -> PosSale | None:
        existing = await ctx.db.scalar(select(PosSale).where(PosSale.client_id == data.client_id))
        if existing is not None and existing.device_id != data.device_id:
            raise conflict()
        return existing

    existing = await saved()
    if existing is not None:
        return existing, False
    await service.own_row(auth, Campus, data.campus_id)
    items = await service.items(auth, [line.item_id for line in data.lines])
    learner = None
    if data.buyer_ref_id is not None:
        profile = await service.own_row(auth, RoleProfile, data.buyer_ref_id)
        if profile.kind != data.buyer_kind:
            raise not_found()
        if profile.kind == "learner":
            learner = await ctx.db.scalar(select(Learner).where(Learner.person_id == profile.person_id))
            if learner is None:
                raise not_found()
    matched = learner is not None and await service.allergy_match(auth, learner.id, items)
    if matched and data.override_reason is None:
        raise ApiError(
            409,
            "conflict",
            "The record is not in a state that allows this.",
            [ApiErrorDetail(path="allergy_check", message="Override required")],
        )
    if data.payment == "meal_plan":
        day = await tenant_date(auth, data.at)
        if learner is None:
            raise conflict()
        plan = await ctx.db.scalar(
            select(MealPlan.id)
            .where(
                MealPlan.learner_id == learner.id,
                MealPlan.status == "active",
                MealPlan.starts_on <= day,
                MealPlan.ends_on >= day,
            )
            .limit(1)
        )
        if plan is None:
            raise conflict()
    row_id = f"pos-sale-{uuid4()}"
    try:
        async with ctx.db.begin_nested():
            entry_id = await wallet_posting(writer, data, row_id) if data.payment == "wallet" else None
            reason = None
            if matched and data.override_reason is not None:
                try:
                    reason = await cipher.encrypt(
                        key_name(ctx.tenant.tenant_id, "field_health"),
                        "pos_sales.override_reason",
                        data.override_reason,
                    )
                except KeyDestroyed:
                    raise conflict() from None
            row = PosSale(
                id=row_id,
                tenant_id=ctx.tenant.tenant_id,
                wallet_entry_id=entry_id,
                override_reason=reason,
                override_by_staff_profile_id=writer.staff_id if matched else None,
                recorded_by_staff_profile_id=writer.staff_id,
                **data.model_dump(exclude={"lines", "override_reason"}),
            )
            ctx.db.add(row)
            await ctx.db.flush()
            ctx.db.add_all(
                [
                    PosSaleLine(tenant_id=row.tenant_id, pos_sale_id=row.id, position=position, **line.model_dump())
                    for position, line in enumerate(data.lines)
                ]
            )
            await ctx.db.flush()
    except IntegrityError as exc:
        if _constraint_name(exc) in ("uq_pos_sales_client_id", "uq_wallet_entries_tenant_client_id"):
            existing = await saved()
            if existing is not None:
                return existing, False
            raise conflict() from None
        raise
    await writer.audit("posSale", row.id, *(to_camel(name) for name in PosSaleOut.model_fields))
    if matched:
        await Writer(auth, "m54.allergy.override", writer.staff_id).audit("posSale", row.id, "allergyOverride")
    return row, True
