"""Wallet refunds of a cancelled trip: append-only, one per payment."""

from datetime import UTC, datetime
from uuid import uuid4

from pydantic.alias_generators import to_camel
from sqlalchemy import func, select

from nexus.modules.m47.service import conflict
from nexus.modules.m56.ledger import post_entry
from nexus.modules.m56.models import Wallet, WalletEntry
from nexus.modules.m56.writes import Writer
from nexus.modules.m66.models import Trip, TripPayment, TripRefund
from nexus.modules.m66.schemas import TripRefundOut, TripRefundRunOut
from nexus.modules.m66.writes import own_row


async def refund_trip(writer: Writer, trip_id: str) -> TripRefundRunOut:
    """Credit every wallet payment that has no refund yet; a second run adds nothing."""
    auth = writer.auth
    db = auth.ctx.db
    trip = await own_row(auth, Trip, trip_id)
    if trip.status != "cancelled":
        raise conflict()
    # A payment locks its wallet and then the trip, so locking the trip row here could deadlock.
    scope = f"m66-refund:{trip.tenant_id}:{trip.id}"
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(scope, 0))))
    due = await db.execute(
        select(TripPayment, WalletEntry.wallet_id)
        .join(WalletEntry, WalletEntry.id == TripPayment.wallet_entry_id)
        .where(
            TripPayment.trip_id == trip.id,
            TripPayment.method == "wallet",
            ~select(TripRefund.id).where(TripRefund.trip_payment_id == TripPayment.id).exists(),
        )
        .order_by(WalletEntry.wallet_id, TripPayment.id)
    )
    now = datetime.now(UTC)
    for payment, wallet_id in due.all():
        wallet = (await db.scalars(select(Wallet).where(Wallet.id == wallet_id).with_for_update())).one()
        refund_id = f"trip-refund-{uuid4()}"
        entry = await post_entry(
            writer,
            wallet,
            "refund",
            payment.amount,
            source=("M66", refund_id),
            recorder=writer.staff_id,
            currency=payment.currency,
            at=now,
        )
        db.add(
            TripRefund(
                id=refund_id,
                tenant_id=trip.tenant_id,
                trip_id=trip.id,
                trip_payment_id=payment.id,
                learner_id=payment.learner_id,
                amount=payment.amount,
                currency=payment.currency,
                wallet_entry_id=entry.id,
                recorded_by_staff_profile_id=writer.staff_id,
                at=now,
            )
        )
        await writer.audit("tripRefund", refund_id, *(to_camel(name) for name in TripRefundOut.model_fields))
    rows = await db.scalars(
        select(TripRefund).where(TripRefund.trip_id == trip.id).order_by(TripRefund.at, TripRefund.id)
    )
    online = select(func.count()).where(TripPayment.trip_id == trip.id, TripPayment.method == "online")
    return TripRefundRunOut.model_validate(
        {
            "trip_id": trip.id,
            "refunds": [TripRefundOut.model_validate(row, from_attributes=True) for row in rows],
            "other_payment_count": (await db.execute(online)).scalar_one(),
        }
    )
