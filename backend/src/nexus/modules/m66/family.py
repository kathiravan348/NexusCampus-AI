"""M66 consent, payment and roll-call writes."""

from datetime import UTC, datetime
from uuid import uuid4

from pydantic.alias_generators import to_camel
from sqlalchemy import func, select

from nexus.core.permissions import Authorized
from nexus.modules.m02.models import Person
from nexus.modules.m13.models import Learner
from nexus.modules.m14.models import current_guardians
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m52.service import own_learners
from nexus.modules.m53.service import profiles
from nexus.modules.m56.ledger import post_entry
from nexus.modules.m56.models import Wallet
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m66 import service
from nexus.modules.m66.models import (
    Trip,
    TripConsent,
    TripConsentFile,
    TripLearner,
    TripPayment,
    TripRollCall,
    TripRollCallMark,
)
from nexus.modules.m66.schemas import ConsentIn, PaymentIn, RollIn, TripConsentOut, TripPaymentOut, TripRollCallOut
from nexus.modules.m66.writes import own_row


async def linked(auth: Authorized, learner_id: str, guardian_id: str) -> bool:
    return (
        await auth.ctx.db.scalar(
            select(current_guardians.c.guardian_person_id)
            .join(Learner, Learner.person_id == current_guardians.c.learner_person_id)
            .where(Learner.id == learner_id, current_guardians.c.guardian_person_id == guardian_id)
            .limit(1)
        )
        is not None
    )


async def family_trip(
    writer: Writer, trip_id: str, learner_id: str, paper: bool, *, lock: bool = True, signing: bool = False
) -> Trip:
    auth = writer.auth
    trip = await service.scoped_trip(auth, trip_id, lock=lock)
    if (
        await auth.ctx.db.scalar(
            select(TripLearner.learner_id).where(TripLearner.trip_id == trip.id, TripLearner.learner_id == learner_id)
        )
        is None
    ):
        raise not_found()
    if paper:
        if writer.staff_id is None or not await service.manages(auth, trip.id):
            raise not_found()
    elif signing:
        eligible = await service.signable(auth)
        if (
            not auth.grants.has(service.FAMILY)
            or trip.status == "planning"
            or await auth.ctx.db.scalar(eligible.where(Learner.id == learner_id)) is None
        ):
            raise not_found()
    elif (
        not auth.grants.has(service.FAMILY)
        or not any(p.kind == "guardian" for p in await profiles(auth))
        or await auth.ctx.db.scalar(own_learners(auth).where(Learner.id == learner_id)) is None
        or not await linked(auth, learner_id, auth.ctx.person_id)
        or trip.status == "planning"
    ):
        raise not_found()
    return trip


async def consent(writer: Writer, body: ConsentIn) -> TripConsentOut:
    auth = writer.auth
    db = auth.ctx.db
    paper = body.signature_method == "paper_scan"
    if not paper and body.signature_method != "portal_click":
        raise not_found()
    trip = await family_trip(writer, body.trip_id, body.learner_id, paper, signing=True)
    if trip.status not in ("open_for_consent", "confirmed"):
        raise conflict()
    guardian = body.guardian_person_id or auth.ctx.person_id
    person = await db.scalar(
        select(Person).join(Learner, Learner.person_id == Person.id).where(Learner.id == body.learner_id)
    )
    if not person or person.retention_state != "active":
        raise not_found()
    if person.is_minor:
        if not await linked(auth, body.learner_id, guardian):
            raise not_found()
    elif paper or guardian != person.id:
        raise not_found()
    if body.trip_version != trip.current_version and (body.trip_version is not None or not person.is_minor):
        raise conflict()
    if paper:
        file = await db.scalar(
            select(TripConsentFile).where(TripConsentFile.id == body.paper_file_id).with_for_update()
        )
        if (
            file is None
            or file.completed_at is None
            or file.trip_id != trip.id
            or file.learner_id != body.learner_id
            or await db.scalar(select(TripConsent.id).where(TripConsent.paper_file_id == file.id)) is not None
        ):
            raise invalid_field("paperFileId")
    latest = await db.scalar(
        select(TripConsent.decision)
        .where(
            TripConsent.trip_id == trip.id,
            TripConsent.trip_version == trip.current_version,
            TripConsent.learner_id == body.learner_id,
            TripConsent.guardian_person_id == guardian,
        )
        .order_by(TripConsent.at.desc(), TripConsent.id.desc())
        .limit(1)
    )
    if body.decision == "withdrawn" and latest != "given":
        raise conflict()
    row = TripConsent(
        id=f"trip-consent-{uuid4()}",
        tenant_id=trip.tenant_id,
        trip_version=trip.current_version,
        guardian_person_id=guardian,
        at=datetime.now(UTC),
        **body.model_dump(exclude={"guardian_person_id", "trip_version"}),
    )
    db.add(row)
    await writer.audit("tripConsent", row.id, *(to_camel(name) for name in TripConsentOut.model_fields))
    return TripConsentOut.model_validate(row, from_attributes=True)


async def pay(writer: Writer, body: PaymentIn) -> TripPaymentOut:
    auth = writer.auth
    db = auth.ctx.db
    paper = body.method == "waived"
    await family_trip(writer, body.trip_id, body.learner_id, paper, lock=False)
    wallet = None
    if body.method == "wallet":
        learner = await own_row(auth, Learner, body.learner_id)
        wallet = await db.scalar(
            select(Wallet)
            .where(Wallet.holder_kind == "learner", Wallet.holder_ref_id == learner.role_profile_id)
            .order_by(Wallet.id)
            .limit(1)
            .with_for_update()
        )
    trip = await family_trip(writer, body.trip_id, body.learner_id, paper)
    version = await service.current_version(auth, trip)
    if (
        trip.status == "cancelled"
        or version.cost_per_learner == 0
        or await db.scalar(
            select(TripPayment.id).where(TripPayment.trip_id == trip.id, TripPayment.learner_id == body.learner_id)
        )
        is not None
    ):
        raise conflict()
    row_id = f"trip-payment-{uuid4()}"
    now = datetime.now(UTC)
    entry_id = None
    if body.method == "wallet":
        if wallet is None:
            raise not_found()
        entry = await post_entry(
            writer,
            wallet,
            "purchase",
            -version.cost_per_learner,
            source=("M66", row_id),
            recorder=None,
            currency=version.currency,
            at=now,
        )
        entry_id = entry.id
    row = TripPayment(
        id=row_id,
        tenant_id=trip.tenant_id,
        amount=version.cost_per_learner,
        currency=version.currency,
        wallet_entry_id=entry_id,
        waived_by_staff_profile_id=writer.staff_id if paper else None,
        at=now,
        **body.model_dump(),
    )
    db.add(row)
    await writer.audit("tripPayment", row.id, *(to_camel(name) for name in TripPaymentOut.model_fields))
    return TripPaymentOut.model_validate(row, from_attributes=True)


async def roll_scope(auth: Authorized, trip_id: str, *, lock: bool = False) -> Trip:
    row = await service.scoped_trip(auth, trip_id, lock=lock)
    if not await service.full_scope(auth, trip_id):
        raise not_found()
    return row


async def roll(writer: Writer, body: RollIn) -> tuple[TripRollCallOut, bool]:
    auth = writer.auth
    db = auth.ctx.db
    await roll_scope(auth, body.trip_id)
    lock_key = f"m66:{auth.ctx.tenant.tenant_id}:{body.client_id}"
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(lock_key, 0))))
    trip = await roll_scope(auth, body.trip_id, lock=True)
    existing = await db.scalar(select(TripRollCall).where(TripRollCall.client_id == body.client_id))
    if existing is not None:
        await roll_scope(auth, existing.trip_id)
        if existing.device_id != body.device_id:
            raise conflict()
        return await service.roll_out(auth, existing), False
    learners = set(await db.scalars(select(TripLearner.learner_id).where(TripLearner.trip_id == trip.id)))
    if trip.status != "running" or any(mark.learner_id not in learners for mark in body.marks):
        raise conflict()
    row = TripRollCall(
        id=f"trip-roll-call-{uuid4()}",
        tenant_id=trip.tenant_id,
        taken_by_staff_profile_id=writer.staff_id,
        **body.model_dump(exclude={"marks"}),
    )
    db.add(row)
    await db.flush()
    db.add_all(
        [
            TripRollCallMark(
                tenant_id=trip.tenant_id,
                roll_call_id=row.id,
                position=i,
                learner_id=mark.learner_id,
                status=mark.status,
            )
            for i, mark in enumerate(body.marks)
        ]
    )
    await writer.audit("tripRollCall", row.id, *(to_camel(name) for name in TripRollCallOut.model_fields))
    return await service.roll_out(auth, row), True
