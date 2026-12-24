"""M64 ticket writes, using wallet then event lock order."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

from pydantic.alias_generators import to_camel
from sqlalchemy import select

from nexus.modules.m02.models import RoleProfile
from nexus.modules.m14.models import current_guardians
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m56.ledger import post_entry
from nexus.modules.m56.models import Wallet, WalletEntry
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m64 import service
from nexus.modules.m64.models import CampusEvent, EventRegistration
from nexus.modules.m64.schemas import CheckIn, EventRegistrationOut, RegistrationIn
from nexus.modules.m64.writes import own_row


async def register(writer: Writer, body: RegistrationIn) -> EventRegistrationOut:
    auth = writer.auth
    db = auth.ctx.db
    await own_row(auth, CampusEvent, body.event_id)
    manager = auth.grants.has(service.MANAGE)
    ref = body.attendee_ref_id
    if body.attendee_kind in ("learner", "staff"):
        profile = await own_row(auth, RoleProfile, ref or "")
        if profile.kind != body.attendee_kind:
            raise not_found()
        if not manager:
            if body.attendee_kind == "staff" and ref != writer.staff_id:
                raise not_found()
            if (
                body.attendee_kind == "learner"
                and await db.scalar(service.learner_profiles(auth).where(RoleProfile.id == ref)) is None
            ):
                raise not_found()
    elif body.attendee_kind == "guardian":
        if (not manager and ref != auth.ctx.person_id) or await db.scalar(
            select(current_guardians.c.guardian_person_id).where(current_guardians.c.guardian_person_id == ref).limit(1)
        ) is None:
            raise not_found()
    elif not manager:
        raise not_found()
    wallet = None
    if body.payment == "wallet" and body.attendee_kind == "learner":
        wallet = await db.scalar(
            select(Wallet)
            .where(Wallet.holder_kind == "learner", Wallet.holder_ref_id == ref)
            .order_by(Wallet.id)
            .limit(1)
            .with_for_update()
        )
    event = await own_row(auth, CampusEvent, body.event_id, lock=True)
    audience = {"learner": "learners", "staff": "staff", "guardian": "guardians", "guest": "public"}
    if event.status != "published" or audience[body.attendee_kind] not in event.audiences:
        raise conflict()
    if (body.payment == "free") != (event.ticket_price is None) or (
        body.payment == "wallet" and body.attendee_kind != "learner"
    ):
        raise invalid_field("payment")
    full = event.capacity is not None and await service.reserved(auth, event.id) + body.ticket_count > event.capacity
    if full and body.payment != "free":
        raise conflict()
    if (
        await db.scalar(
            select(EventRegistration.id)
            .where(
                EventRegistration.event_id == event.id,
                EventRegistration.attendee_kind == body.attendee_kind,
                EventRegistration.attendee_ref_id == ref,
                EventRegistration.guest_name == body.guest_name,
                EventRegistration.status.not_in(("cancelled", "no_show")),
            )
            .limit(1)
        )
        is not None
    ):
        raise conflict()
    row_id = f"event-registration-{uuid4()}"
    now = datetime.now(UTC)
    entry_id = None
    if body.payment == "wallet":
        if wallet is None:
            raise not_found()
        entry = await post_entry(
            writer,
            wallet,
            "purchase",
            -(event.ticket_price or 0) * body.ticket_count,
            source=("M64", row_id),
            recorder=writer.staff_id,
            currency=event.currency,
            at=now,
        )
        entry_id = entry.id
    row = EventRegistration(
        id=row_id,
        tenant_id=auth.ctx.tenant.tenant_id,
        status="waitlisted" if full else "registered",
        wallet_entry_id=entry_id,
        checked_in_at=None,
        client_id=None,
        created_at=now,
        updated_at=now,
        **body.model_dump(),
    )
    db.add(row)
    await writer.audit("eventRegistration", row.id, *(to_camel(name) for name in EventRegistrationOut.model_fields))
    return await service.registration_out(auth, row)


async def cancel(writer: Writer, row_id: str) -> EventRegistrationOut:
    auth = writer.auth
    db = auth.ctx.db
    row = await service.scoped_registration(auth, row_id)
    purchase = None
    wallet = None
    if row.wallet_entry_id is not None:
        purchase = await own_row(auth, WalletEntry, row.wallet_entry_id)
        wallet = await own_row(auth, Wallet, purchase.wallet_id, lock=True)
    event = await own_row(auth, CampusEvent, row.event_id, lock=True)
    row = await own_row(auth, EventRegistration, row_id, lock=True)
    if row.status not in ("registered", "waitlisted"):
        raise conflict()
    now = datetime.now(UTC)
    if now < row.created_at:
        raise invalid_field("updatedAt")
    if purchase is not None and wallet is not None:
        await post_entry(
            writer,
            wallet,
            "refund",
            -purchase.amount,
            source=("M64", row.id),
            recorder=writer.staff_id,
            currency=purchase.currency,
            at=now,
        )
    was_registered = row.status == "registered"
    row.status = "cancelled"
    row.updated_at = now
    await db.flush()
    if was_registered:
        space = None if event.capacity is None else event.capacity - await service.reserved(auth, event.id)
        waiting = await db.scalars(
            select(EventRegistration)
            .where(
                EventRegistration.event_id == event.id,
                EventRegistration.status == "waitlisted",
                EventRegistration.payment == "free",
            )
            .order_by(EventRegistration.created_at, EventRegistration.id)
            .with_for_update()
        )
        for candidate in waiting:
            if space is not None:
                if candidate.ticket_count > space:
                    continue
                space -= candidate.ticket_count
            if now < candidate.created_at:
                raise invalid_field("updatedAt")
            candidate.status = "registered"
            candidate.updated_at = now
    await writer.audit("eventRegistration", row.id, *(to_camel(name) for name in EventRegistrationOut.model_fields))
    return await service.registration_out(auth, row)


async def check_in(writer: Writer, row: EventRegistration, body: CheckIn) -> EventRegistrationOut:
    now = datetime.now(UTC)
    if row.status == "attended" and row.client_id == body.client_id:
        return await service.registration_out(writer.auth, row)
    if row.status != "registered" or body.at > now + timedelta(minutes=5):
        raise conflict()
    if now < row.created_at:
        raise invalid_field("updatedAt")
    row.status = "attended"
    row.checked_in_at = body.at
    row.client_id = body.client_id
    row.updated_at = now
    await writer.audit("eventRegistration", row.id, "status", "checkedInAt", "clientId", "updatedAt")
    return await service.registration_out(writer.auth, row)
