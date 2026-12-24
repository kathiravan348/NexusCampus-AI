"""Append-only till recording and spending-limit enforcement."""

from datetime import UTC, datetime
from uuid import uuid4

from pydantic.alias_generators import to_camel
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m01.models import Campus
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m54 import service
from nexus.modules.m54.models import DailyMenu, MealPlan, PosSale, PosSaleLine, PreOrder
from nexus.modules.m54.schemas import PosSaleIn, PosSaleOut
from nexus.modules.m56.ledger import check_limit, post_entry
from nexus.modules.m56.models import Wallet
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.writes import _constraint_name
from nexus.modules.m61.service import tenant_date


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
    await check_limit(writer, wallet, "canteen", data.total, data.at)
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


async def placed_order(writer: Writer, data: PosSaleIn, learner: Learner | None) -> PreOrder | None:
    """Lock the buyer's own placed pre-order; the caller marks it collected with the sale."""
    if data.pre_order_id is None:
        return None
    order = await service.own_row(writer.auth, PreOrder, data.pre_order_id, lock=True)
    if learner is None or order.learner_id != learner.id:
        raise not_found()
    menu = await service.own_row(writer.auth, DailyMenu, order.daily_menu_id)
    if order.status != "placed" or menu.campus_id != data.campus_id:
        raise conflict()
    return order


def _allergy_refusal(path: str, message: str) -> ApiError:
    """Says only whether a person may confirm the sale, never which allergy or item it is."""
    return ApiError(
        409,
        "conflict",
        "The record is not in a state that allows this.",
        [ApiErrorDetail(path=path, message=message)],
    )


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
    severities = await service.allergy_matches(auth, learner.id, items) if learner is not None else set()
    if severities - service.CONFIRMABLE:
        raise _allergy_refusal("allergy_block", "Not allowed")
    matched = bool(severities)
    if matched and data.override_reason is None:
        raise _allergy_refusal("allergy_check", "Override required")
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
    order = await placed_order(writer, data, learner)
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
                **data.model_dump(exclude={"lines", "override_reason", "pre_order_id"}),
            )
            ctx.db.add(row)
            await ctx.db.flush()
            ctx.db.add_all(
                [
                    PosSaleLine(tenant_id=row.tenant_id, pos_sale_id=row.id, position=position, **line.model_dump())
                    for position, line in enumerate(data.lines)
                ]
            )
            if order is not None:
                order.status = "collected"
                order.updated_at = datetime.now(UTC)
            await ctx.db.flush()
    except IntegrityError as exc:
        if _constraint_name(exc) in ("uq_pos_sales_client_id", "uq_wallet_entries_tenant_client_id"):
            existing = await saved()
            if existing is not None:
                return existing, False
            raise conflict() from None
        raise
    await writer.audit("posSale", row.id, *(to_camel(name) for name in PosSaleOut.model_fields))
    if order is not None:
        await writer.audit("preOrder", order.id, "status", "updatedAt")
    if matched:
        await Writer(auth, "m54.allergy.override", writer.staff_id).audit("posSale", row.id, "allergyOverride")
    return row, True
