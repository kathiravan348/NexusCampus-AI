"""Append-only refunds and voids of till sales; the sale itself never changes."""

from collections import Counter
from datetime import UTC, datetime
from typing import NamedTuple
from uuid import uuid4

from pydantic.alias_generators import to_camel
from sqlalchemy import func, select

from nexus.core.permissions import Authorized
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m54 import service
from nexus.modules.m54.models import PosSale, PosSaleLine, PosSaleRefund, PosSaleRefundLine
from nexus.modules.m54.schemas import PosSaleRefundIn, PosSaleRefundOut, SaleLineOut
from nexus.modules.m56.ledger import post_entry
from nexus.modules.m56.models import Wallet, WalletEntry
from nexus.modules.m56.writes import Writer
from nexus.modules.m61.service import tenant_date


class Line(NamedTuple):
    item_id: str
    unit_price: int
    quantity: int


async def refund_lines(auth: Authorized, sale: PosSale, data: PosSaleRefundIn, now: datetime) -> list[Line]:
    """What this refund gives back, checked against the sale and its earlier refunds."""
    db = auth.ctx.db
    sold = [
        Line(line.item_id, line.unit_price, line.quantity)
        for line in await db.scalars(
            select(PosSaleLine).where(PosSaleLine.pos_sale_id == sale.id).order_by(PosSaleLine.position)
        )
    ]
    earlier = list(await db.scalars(select(PosSaleRefund).where(PosSaleRefund.pos_sale_id == sale.id)))
    if data.lines is None:
        if earlier or await tenant_date(auth, sale.at) != await tenant_date(auth, now):
            raise conflict()
        return sold
    if sale.payment == "meal_plan" or any(row.kind == "void" for row in earlier):
        raise conflict()
    remaining: Counter[tuple[str, int]] = Counter()
    for line in sold:
        remaining[line.item_id, line.unit_price] += line.quantity
    for back in await db.scalars(
        select(PosSaleRefundLine).where(PosSaleRefundLine.refund_id.in_([row.id for row in earlier]))
    ):
        remaining[back.item_id, back.unit_price] -= back.quantity
    wanted = [Line(line.item_id, line.unit_price, line.quantity) for line in data.lines]
    if any(line.quantity > remaining[line.item_id, line.unit_price] for line in wanted):
        raise conflict()
    return wanted


async def credit_wallet(writer: Writer, sale: PosSale, total: int, refund_id: str) -> str | None:
    """Credit the wallet that paid, found through the sale's own entry and never through the request."""
    if sale.wallet_entry_id is None or total == 0:
        return None
    wallet = await writer.auth.ctx.db.scalar(
        select(Wallet)
        .join(WalletEntry, WalletEntry.wallet_id == Wallet.id)
        .where(WalletEntry.id == sale.wallet_entry_id, Wallet.tenant_id == sale.tenant_id)
        .with_for_update(of=Wallet)
    )
    if wallet is None:
        raise not_found()
    entry = await post_entry(
        writer,
        wallet,
        "refund",
        total,
        source=("M54", refund_id),
        recorder=writer.staff_id,
        currency=sale.currency,
    )
    return entry.id


async def refund(writer: Writer, sale_id: str, data: PosSaleRefundIn) -> PosSaleRefund:
    auth = writer.auth
    db = auth.ctx.db
    sale = await service.own_row(auth, PosSale, sale_id)
    # nexus_app may not UPDATE pos_sales, so an advisory lock stands in for the row lock. The sale never changes.
    scope = f"m54-refund:{sale.tenant_id}:{sale.id}"
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(scope, 0))))
    now = datetime.now(UTC)
    lines = await refund_lines(auth, sale, data, now)
    total = sum(line.quantity * line.unit_price for line in lines)
    refund_id = f"pos-sale-refund-{uuid4()}"
    row = PosSaleRefund(
        id=refund_id,
        tenant_id=sale.tenant_id,
        pos_sale_id=sale.id,
        kind=data.kind,
        total=total,
        currency=sale.currency,
        reason=data.reason,
        wallet_entry_id=await credit_wallet(writer, sale, total, refund_id),
        recorded_by_staff_profile_id=writer.staff_id,
        at=now,
    )
    db.add(row)
    await db.flush()
    db.add_all(
        [
            PosSaleRefundLine(tenant_id=sale.tenant_id, refund_id=refund_id, position=position, **line._asdict())
            for position, line in enumerate(lines)
        ]
    )
    await writer.audit("posSaleRefund", refund_id, *(to_camel(name) for name in PosSaleRefundOut.model_fields))
    return row


async def refund_out(auth: Authorized, row: PosSaleRefund) -> PosSaleRefundOut:
    lines = await auth.ctx.db.scalars(
        select(PosSaleRefundLine).where(PosSaleRefundLine.refund_id == row.id).order_by(PosSaleRefundLine.position)
    )
    return PosSaleRefundOut.model_validate(
        {
            **service.values(row, PosSaleRefundOut, "sale_id", "lines"),
            "sale_id": row.pos_sale_id,
            "lines": [SaleLineOut.model_validate(line, from_attributes=True) for line in lines],
        }
    )
