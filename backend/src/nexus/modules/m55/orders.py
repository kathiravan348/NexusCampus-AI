"""Shop order placement and collection."""

from datetime import UTC, datetime
from uuid import uuid4

from pydantic.alias_generators import to_camel
from sqlalchemy import select

from nexus.modules.m01.models import Campus
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m55 import service
from nexus.modules.m55.models import ShopOrder, ShopOrderLine, ShopProduct, ShopVariant
from nexus.modules.m55.schemas import OrderIn, OrderOut
from nexus.modules.m55.stock import move_stock
from nexus.modules.m56.ledger import check_limit, post_entry
from nexus.modules.m56.models import Wallet, WalletEntry
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.writes import invalid_field


async def place(writer: Writer, body: OrderIn) -> OrderOut:
    auth = writer.auth
    db = auth.ctx.db
    if not auth.grants.has(service.MANAGE) and (
        body.learner_id is None
        or await db.scalar(service.own_learners(auth).where(Learner.id == body.learner_id)) is None
    ):
        raise not_found()
    learner = await service.own_row(auth, Learner, body.learner_id) if body.learner_id is not None else None
    await service.own_row(auth, Campus, body.campus_id)
    variants = []
    for line in body.lines:
        variant = await service.own_row(auth, ShopVariant, line.variant_id)
        product = await service.own_row(auth, ShopProduct, variant.product_id)
        if (
            not variant.active
            or not product.active
            or (product.campus_id is not None and product.campus_id != body.campus_id)
        ):
            raise conflict()
        variants.append(variant)
    currency = variants[0].currency
    if any(variant.currency != currency for variant in variants):
        raise conflict()
    total = sum(line.quantity * variant.price for line, variant in zip(body.lines, variants, strict=True))
    if total > 9007199254740991:
        raise invalid_field("total")
    row_id = f"shop-order-{uuid4()}"
    now = datetime.now(UTC)
    entry_id = None
    if body.payment == "wallet":
        if learner is None:
            raise not_found()
        profile = await db.scalar(
            select(RoleProfile).where(RoleProfile.kind == "learner", RoleProfile.person_id == learner.person_id)
        )
        if profile is None:
            raise not_found()
        wallet = await db.scalar(
            select(Wallet)
            .where(Wallet.holder_kind == "learner", Wallet.holder_ref_id == profile.id)
            .order_by(Wallet.id)
            .with_for_update()
            .limit(1)
        )
        if wallet is None:
            raise not_found()
        await check_limit(writer, wallet, "store", total, now)
        entry = await post_entry(
            writer,
            wallet,
            "purchase",
            -total,
            source=("M55", row_id),
            recorder=writer.staff_id,
            currency=currency,
            at=now,
        )
        entry_id = entry.id
    row = ShopOrder(
        id=row_id,
        tenant_id=auth.ctx.tenant.tenant_id,
        placed_by_person_id=auth.ctx.person_id,
        total=total,
        currency=currency,
        status="placed" if body.payment == "cash_on_collection" else "paid",
        wallet_entry_id=entry_id,
        collected_at=None,
        created_at=now,
        updated_at=now,
        **body.model_dump(exclude={"lines"}),
    )
    db.add(row)
    await db.flush()
    db.add_all(
        [
            ShopOrderLine(
                tenant_id=row.tenant_id,
                order_id=row.id,
                position=position,
                unit_price=variant.price,
                **line.model_dump(),
            )
            for position, (line, variant) in enumerate(zip(body.lines, variants, strict=True))
        ]
    )
    await writer.audit("shopOrder", row.id, *(to_camel(name) for name in OrderOut.model_fields))
    return await service.order_out(auth, row)


async def update(writer: Writer, row: ShopOrder, status: str) -> OrderOut:
    auth = writer.auth
    now = datetime.now(UTC)
    if status == "cancelled":
        if row.status != "placed" and not (row.status == "paid" and auth.grants.has(service.MANAGE)):
            raise conflict()
        if row.wallet_entry_id is not None:
            purchase = await service.own_row(auth, WalletEntry, row.wallet_entry_id)
            wallet = await service.own_row(auth, Wallet, purchase.wallet_id, lock=True)
            await post_entry(
                writer,
                wallet,
                "refund",
                -purchase.amount,
                source=("M55", row.id),
                recorder=writer.staff_id,
                currency=row.currency,
                at=now,
            )
        row.wallet_entry_id = None
        row.provider_reference = None
    elif status == "ready":
        if row.status != "paid" and not (row.status == "placed" and row.payment == "cash_on_collection"):
            raise conflict()
    elif row.status != "ready":
        raise conflict()
    if status == "collected":
        lines = await auth.ctx.db.scalars(select(ShopOrderLine).where(ShopOrderLine.order_id == row.id))
        await move_stock(writer, lines, "issue", row.id, now)
    row.status = status
    row.collected_at = now if status == "collected" else None
    row.updated_at = now
    await writer.audit("shopOrder", row.id, *(to_camel(name) for name in OrderOut.model_fields))
    return await service.order_out(auth, row)
