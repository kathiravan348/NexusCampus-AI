"""M41 writes in D108 check order, with tenant-scoped locking and idempotency."""

import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.audit import AuditInput, record_audit
from nexus.core.errors import ApiError
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m13.models import Learner
from nexus.modules.m18.models import FeeInvoice
from nexus.modules.m30.service import not_found
from nexus.modules.m34.service import require_key
from nexus.modules.m41.models import ClassSession, PackPurchase, SessionBooking, SessionPack
from nexus.modules.m41.schemas import (
    BookingCancelIn,
    PackPurchaseIn,
    SessionBookingIn,
    client_id_for_replay,
    invalid,
    parse,
)

READ = "m41.course.read"
MANAGE = "m41.booking.manage"
LEARNER_CANCEL_WINDOW = timedelta(days=1)
HOLDS_SEAT = ("booked", "attended")
UNUSABLE_INVOICE = ("draft", "void", "written_off")


def now() -> datetime:
    return datetime.now(UTC)


def _conflict() -> ApiError:
    return ApiError(409, "conflict", "The session course record cannot be changed.")


async def found[Row](db: AsyncSession, statement: Select[Row]) -> Row:
    row = await db.scalar(statement)
    if row is None:
        raise not_found()
    return row


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    now: datetime
    today: date

    @property
    def db(self) -> AsyncSession:
        return self.auth.ctx.db

    @property
    def tenant_id(self) -> str:
        return self.auth.ctx.tenant.tenant_id

    @property
    def user_id(self) -> str:
        return self.auth.ctx.user_id

    async def lock(self, *scope: str) -> None:
        # Use a transaction lock for logical keys that may have no row yet.
        key = json.dumps(("m41", self.tenant_id, *scope), separators=(",", ":"))
        await self.db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(key, 0))))

    async def audit(self, action: str, target_type: str, target_id: str) -> None:
        await self.db.flush()
        await record_audit(
            self.db,
            self.auth.ctx.tenant,
            AuditInput(
                action=action,
                actor_kind="user",
                actor_id=self.user_id,
                target_type=target_type,
                target_id=target_id,
                changes=(),
            ),
        )


def _key(header: str | None) -> str:
    checked = require_key(header.strip() if header else None)
    return hashlib.sha256(checked.encode()).hexdigest()


async def purchase_pack(w: Writer, header: str | None, body: bytes) -> tuple[PackPurchase, bool]:
    key = _key(header)
    await w.lock("purchase-key", w.user_id, key)
    saved = await w.db.scalar(
        select(PackPurchase).where(
            PackPurchase.tenant_id == w.tenant_id,
            PackPurchase.request_user_id == w.user_id,
            PackPurchase.request_key == key,
        )
    )
    if saved is not None:
        return saved, False
    data = parse(PackPurchaseIn, body)
    pack = await found(w.db, select(SessionPack).where(SessionPack.id == data.pack_id))
    learner_id = await found(w.db, select(Learner.id).where(Learner.id == data.learner_id))
    invoice = None
    if data.fee_invoice_id is not None:
        invoice = await found(w.db, select(FeeInvoice).where(FeeInvoice.id == data.fee_invoice_id))
    if not pack.active:
        raise _conflict()
    if pack.trial:
        await w.lock("trial", pack.course_id, learner_id)
        second_trial = await w.db.scalar(
            select(PackPurchase.id)
            .join(SessionPack, PackPurchase.pack_id == SessionPack.id)
            .where(PackPurchase.learner_id == learner_id, SessionPack.trial, SessionPack.course_id == pack.course_id)
            .limit(1)
        )
        if second_trial is not None:
            raise _conflict()

    if pack.price == 0:
        if invoice is not None:
            raise invalid("feeInvoiceId")
    else:
        if (
            invoice is None
            or invoice.learner_id != learner_id
            or invoice.currency != pack.currency
            or invoice.status in UNUSABLE_INVOICE
        ):
            raise invalid("feeInvoiceId")
        await w.lock("invoice", invoice.id)
        used = await w.db.scalar(select(PackPurchase.id).where(PackPurchase.fee_invoice_id == invoice.id))
        if used is not None:
            raise invalid("feeInvoiceId")

    row = PackPurchase(
        id=new_id("ppu"),
        tenant_id=w.tenant_id,
        pack_id=pack.id,
        learner_id=learner_id,
        purchased_at=w.now,
        expires_on=w.today + timedelta(days=pack.validity_days),
        sessions_total=pack.sessions,
        sessions_used=0,
        fee_invoice_id=data.fee_invoice_id,
        status="active",
        request_user_id=w.user_id,
        request_key=key,
    )
    w.db.add(row)
    await w.audit("m41.pack.purchased", "packPurchase", row.id)
    return row, True


async def _check_seat(w: Writer, session: ClassSession, learner_id: str) -> None:
    if session.status != "scheduled" or session.starts_at <= w.now:
        raise _conflict()
    seats, already_booked = (
        await w.db.execute(
            select(
                func.count(),
                func.count().filter(SessionBooking.learner_id == learner_id, SessionBooking.status == "booked"),
            ).where(SessionBooking.session_id == session.id, SessionBooking.status.in_(HOLDS_SEAT))
        )
    ).one()
    if seats >= session.capacity or already_booked:
        raise _conflict()


async def _check_make_up(w: Writer, missed: SessionBooking, course_id: str, learner_id: str) -> None:
    missed_course = await found(w.db, select(ClassSession.course_id).where(ClassSession.id == missed.session_id))
    used = await w.db.scalar(
        select(SessionBooking.id)
        .where(SessionBooking.make_up_for_booking_id == missed.id, SessionBooking.status.in_(HOLDS_SEAT))
        .limit(1)
    )
    if (
        missed.learner_id != learner_id
        or missed.status not in ("no_show", "cancelled_by_institution")
        or missed_course != course_id
        or used is not None
    ):
        raise _conflict()


async def book_session(w: Writer, header: str | None, body: bytes) -> tuple[SessionBooking, bool]:
    key = _key(header)
    await w.lock("book-key", w.user_id, key)
    saved = await w.db.scalar(
        select(SessionBooking).where(
            SessionBooking.tenant_id == w.tenant_id,
            SessionBooking.request_user_id == w.user_id,
            SessionBooking.request_key == key,
        )
    )
    if saved is not None:
        return saved, False
    client_id = client_id_for_replay(body)
    if client_id is not None:
        await w.lock("client", str(client_id))
        saved = await w.db.scalar(
            select(SessionBooking).where(SessionBooking.tenant_id == w.tenant_id, SessionBooking.client_id == client_id)
        )
        if saved is not None:
            return saved, False

    data = parse(SessionBookingIn, body)
    if not await w.db.scalar(select(func.public.m41_lock_class_session(data.session_id))):
        raise not_found()
    session = await found(w.db, select(ClassSession).where(ClassSession.id == data.session_id))
    learner_id = await found(w.db, select(Learner.id).where(Learner.id == data.learner_id))
    await found(w.db, select(PackPurchase.id).where(PackPurchase.id == data.purchase_id))
    missed = None
    if data.make_up_for_booking_id is not None:
        missed = await found(
            w.db, select(SessionBooking).where(SessionBooking.id == data.make_up_for_booking_id).with_for_update()
        )
    purchase = await found(w.db, select(PackPurchase).where(PackPurchase.id == data.purchase_id).with_for_update())
    pack = await found(w.db, select(SessionPack).where(SessionPack.id == purchase.pack_id))
    await _check_seat(w, session, learner_id)
    if (
        purchase.learner_id != learner_id
        or purchase.status != "active"
        or purchase.expires_on < w.today
        or pack.course_id != session.course_id
        or pack.trial != (session.kind == "trial")
    ):
        raise _conflict()
    if missed is not None:
        await _check_make_up(w, missed, session.course_id, learner_id)
    else:
        purchase.sessions_used += 1
        if purchase.sessions_used == purchase.sessions_total:
            purchase.status = "exhausted"

    row = SessionBooking(
        id=new_id("sbk"),
        tenant_id=w.tenant_id,
        session_id=session.id,
        learner_id=learner_id,
        purchase_id=purchase.id,
        status="booked",
        deducts_session=missed is None,
        make_up_for_booking_id=data.make_up_for_booking_id,
        client_id=client_id,
        device_id=data.device_id,
        booked_at=w.now,
        request_user_id=w.user_id,
        request_key=key,
    )
    w.db.add(row)
    await w.audit("m41.session.booked", "sessionBooking", row.id)
    return row, True


async def cancel_booking(w: Writer, booking_id: str, header: str | None, body: bytes) -> SessionBooking:
    booking = await found(w.db, select(SessionBooking).where(SessionBooking.id == booking_id).with_for_update())
    key = _key(header)
    if booking.cancel_user_id == w.user_id and booking.cancel_request_key == key:
        return booking

    data = parse(BookingCancelIn, body)
    session = await found(w.db, select(ClassSession).where(ClassSession.id == booking.session_id))
    starts_in = session.starts_at - w.now
    if booking.status != "booked" or starts_in <= timedelta(0):
        raise _conflict()
    by_institution = data.by == "institution"
    if booking.deducts_session and (by_institution or starts_in >= LEARNER_CANCEL_WINDOW):
        purchase = await found(
            w.db, select(PackPurchase).where(PackPurchase.id == booking.purchase_id).with_for_update()
        )
        purchase.sessions_used -= 1
        if purchase.status == "exhausted":
            purchase.status = "active"
        booking.deducts_session = False
    booking.status = "cancelled_by_institution" if by_institution else "cancelled_by_learner"
    booking.cancel_user_id = w.user_id
    booking.cancel_request_key = key
    await w.audit("m41.session.cancelled", "sessionBooking", booking.id)
    return booking
