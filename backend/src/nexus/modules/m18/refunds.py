"""Refunds of received payments and the printed receipt (NEX-807), as `m18Refunds.ts`.

A refund never changes the payment or its invoices: the receipt shows both sides.
"""

from datetime import UTC, datetime

from sqlalchemy import func, insert, select, text

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.core.vault import key_name
from nexus.modules.m01.models import Institution
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.models import Person
from nexus.modules.m02.service import audit
from nexus.modules.m13.models import Learner
from nexus.modules.m15.places import learners_at
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict
from nexus.modules.m18.models import FeeInvoice, FeePayment, FeePaymentAllocation, FeeRefund
from nexus.modules.m18.schemas import (
    FeePaymentOut,
    FeeRefundOut,
    ReceiptLine,
    ReceiptOut,
    RefundDecisionIn,
    RefundIn,
)
from nexus.modules.m18.service import MANAGE, READ, active_staff_id, family_learner_ids, not_found, stored

NAMES = "m13.learner.read"
NEXT = {"requested": ("approved", "rejected"), "approved": ("paid", "rejected")}


async def _own_payment(auth: Authorized, payment_id: str) -> FeePayment | None:
    """A payment whose every invoice belongs to a place where the caller manages fees, locked for refunds."""
    db = auth.ctx.db
    payment = await db.get(FeePayment, payment_id)
    if payment is None:
        return None
    places = set(
        await db.scalars(
            select(Learner.institution_id)
            .join(FeeInvoice, FeeInvoice.learner_id == Learner.id)
            .where(FeeInvoice.id.in_(payment.invoice_ids))
        )
    )
    if not places or not all([await allowed_at(auth, MANAGE, place, None) for place in places]):
        return None
    await db.execute(text("SELECT pg_advisory_xact_lock(hashtext('m18.refund:' || :id))"), {"id": payment.id})
    return payment


def _shown(row: FeeRefund, reason: str) -> FeeRefundOut:
    values = {key: getattr(row, key) for key in FeeRefundOut.model_fields if key != "reason"}
    return stored(FeeRefundOut, {**values, "reason": reason})


async def request_refund(auth: Authorized, data: RefundIn, cipher: FieldCipher) -> FeeRefundOut:
    db, tenant = auth.ctx.db, auth.ctx.tenant.tenant_id
    await active_staff_id(auth)
    payment = await _own_payment(auth, data.payment_id)
    if payment is None or payment.status != "succeeded":
        raise invalid("paymentId", "Choose a received payment of your place")
    taken = await db.scalar(
        select(func.coalesce(func.sum(FeeRefund.amount), 0)).where(
            FeeRefund.payment_id == payment.id, FeeRefund.status != "rejected"
        )
    )
    if data.amount > payment.amount - int(taken or 0):
        raise invalid("amount", "The refund is more than what is left of the payment")
    # The app role may not insert a decision, so its columns stay out of the statement.
    row = (
        await db.execute(
            insert(FeeRefund)
            .values(
                id=new_id("ref"),
                tenant_id=tenant,
                payment_id=payment.id,
                amount=data.amount,
                reason=await cipher.encrypt(key_name(tenant, "tenant_data"), "fee_refunds.reason", data.reason),
                status="requested",
                created_at=datetime.now(UTC),
            )
            .returning(FeeRefund)
        )
    ).scalar_one()
    await audit(auth, "m18.feeRefund.requested", "feeRefund", row.id, list(data.model_dump(by_alias=True)))
    return _shown(row, data.reason)


async def decide(auth: Authorized, refund_id: str, data: RefundDecisionIn, cipher: FieldCipher) -> FeeRefundOut:
    db = auth.ctx.db
    staff = await active_staff_id(auth)
    row = await db.get(FeeRefund, refund_id)
    if row is None or await _own_payment(auth, row.payment_id) is None:
        raise not_found()
    await db.refresh(row)
    if data.status not in NEXT.get(row.status, ()):
        raise conflict("status", "The refund is not at this step")
    row.status, row.decided_by_staff_profile_id = data.status, staff
    row.decided_at = max(datetime.now(UTC), row.created_at)
    await db.flush()
    await audit(auth, f"m18.feeRefund.{data.status}", "feeRefund", row.id, ["status"])
    reason = await cipher.decrypt(key_name(row.tenant_id, "tenant_data"), "fee_refunds.reason", row.reason)
    return _shown(row, reason)


async def receipt(auth: Authorized, payment_id: str) -> ReceiptOut:
    db = auth.ctx.db
    family = await family_learner_ids(auth)
    payment = await db.get(FeePayment, payment_id)
    if payment is None:
        raise not_found()
    found = {
        row.id: row
        for row in await db.execute(
            select(
                FeeInvoice.id,
                FeeInvoice.invoice_number,
                FeeInvoice.learner_id,
                Learner.learner_number,
                func.coalesce(Person.preferred_name, Person.legal_name).label("name"),
                Institution.name.label("institution"),
            )
            .join(Learner, Learner.id == FeeInvoice.learner_id)
            .join(Person, Person.id == Learner.person_id)
            .join(Institution, Institution.id == Learner.institution_id)
            .where(FeeInvoice.id.in_(payment.invoice_ids))
        )
    }
    rows = [found[key] for key in payment.invoice_ids if key in found]
    learners = {row.learner_id for row in rows}

    async def all_at(right: str) -> bool:
        return learners == set(await db.scalars(learners_at(auth, right).where(Learner.id.in_(learners))))

    within = learners <= family if family is not None else await all_at(READ)
    if len(rows) != len(payment.invoice_ids) or not within:
        raise not_found()
    if payment.status != "succeeded":
        raise conflict("status", "Only a received payment has a receipt")
    split = {
        row.invoice_id: row.amount
        for row in await db.scalars(select(FeePaymentAllocation).where(FeePaymentAllocation.payment_id == payment.id))
    }
    if len(rows) == 1:
        split = {rows[0].id: payment.amount}  # known also for payments from before 0135
    refunded = await db.scalar(
        select(func.coalesce(func.sum(FeeRefund.amount), 0)).where(
            FeeRefund.payment_id == payment.id, FeeRefund.status == "paid"
        )
    )
    named = family is not None or await all_at(NAMES)
    await audit(auth, "m18.feeReceipt.printed", "feePayment", payment.id, [])
    return ReceiptOut(
        payment=stored(FeePaymentOut, payment),
        institution_name=rows[0].institution,
        lines=[
            ReceiptLine(
                invoice_number=row.invoice_number,
                learner_number=row.learner_number,
                learner_name=row.name if named else None,
                amount=split.get(row.id),
            )
            for row in rows
            if not split or row.id in split
        ],
        refunded=int(refunded or 0),
    )
