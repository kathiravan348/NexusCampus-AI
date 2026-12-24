"""M53 offline roll calls and out-pass writes."""

from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m14.models import AuthorisedPickup, GuardianRelationship
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m53 import service
from nexus.modules.m53.models import OutPass, RollCall, RollCallMark
from nexus.modules.m53.schemas import (
    OutPassDecisionIn,
    OutPassIn,
    OutPassOut,
    RollCallIn,
    RollCallMarkIn,
    RollCallMarkOut,
    RollCallOut,
)
from nexus.modules.m53.writes import Writer, allocated
from nexus.modules.m60.service import tenant_today
from nexus.modules.m60.writes import _constraint_name, invalid_field


async def start(writer: Writer, data: RollCallIn) -> tuple[RollCall, bool]:
    db = writer.auth.ctx.db
    await service.scope_block(writer.auth, data.block_id)
    await writer.serialize(f"call:{data.client_id}")

    async def saved() -> RollCall | None:
        row = await db.scalar(select(RollCall).where(RollCall.client_id == data.client_id))
        if row is not None:
            await service.scope_block(writer.auth, row.block_id)
            if row.device_id != data.device_id:
                raise conflict()
        return row

    existing = await saved()
    if existing is not None:
        return existing, False
    row = RollCall(
        id=str(data.client_id),
        tenant_id=writer.tenant_id,
        taken_by_staff_profile_id=writer.staff_id,
        **data.model_dump(),
    )
    try:
        async with db.begin_nested():
            db.add(row)
            await db.flush()
    except IntegrityError as exc:
        if _constraint_name(exc) in ("uq_roll_calls_client_id", "pk_roll_calls"):
            existing = await saved()
            if existing is not None:
                return existing, False
        raise
    await writer.audit(
        "rollCall", row.id, *RollCallOut.model_validate(row, from_attributes=True).model_dump(by_alias=True)
    )
    return row, True


async def mark(writer: Writer, data: RollCallMarkIn) -> tuple[RollCallMark, bool]:
    db = writer.auth.ctx.db
    call = await service.scoped_call(writer.auth, data.roll_call_id)
    await writer.serialize(f"mark:{data.client_id}")

    async def saved() -> RollCallMark | None:
        row = await db.scalar(select(RollCallMark).where(RollCallMark.client_id == data.client_id))
        if row is not None:
            await service.scoped_call(writer.auth, row.roll_call_id)
            if row.device_id != data.device_id:
                raise conflict()
        return row

    existing = await saved()
    if existing is not None:
        return existing, False
    await writer.get(Learner, data.learner_id)
    if not await allocated(writer, data.learner_id, call.block_id):
        raise conflict()
    row = RollCallMark(id=f"roll-call-mark-{uuid4()}", tenant_id=writer.tenant_id, **data.model_dump())
    try:
        async with db.begin_nested():
            db.add(row)
            await db.flush()
    except IntegrityError as exc:
        if _constraint_name(exc) == "uq_roll_call_marks_client_id":
            existing = await saved()
            if existing is not None:
                return existing, False
        raise
    await writer.audit(
        "rollCallMark", row.id, *RollCallMarkOut.model_validate(row, from_attributes=True).model_dump(by_alias=True)
    )
    return row, True


async def guardian(writer: Writer, learner: Learner) -> bool:
    auth = writer.auth
    return (
        learner.person_id != auth.ctx.person_id
        and any(p.kind == "guardian" for p in await service.profiles(auth))
        and await auth.ctx.db.scalar(service.own_learners(auth).where(Learner.id == learner.id)) is not None
    )


async def request_scope(writer: Writer, learner_id: str) -> None:
    learner = await writer.get(Learner, learner_id)
    if writer.staff_id and writer.auth.grants.has(service.MANAGE):
        return
    if await guardian(writer, learner):
        return
    if learner.person_id == writer.auth.ctx.person_id and any(
        p.id == learner.role_profile_id and p.kind == "learner" for p in await service.profiles(writer.auth)
    ):
        return
    raise not_found()


async def _may_collect(writer: Writer, data: OutPassIn) -> bool:
    """Whether the guardian or pickup person named may collect this learner today (D318)."""
    db = writer.auth.ctx.db
    today = await tenant_today(writer.auth)
    person = select(Learner.person_id).where(Learner.id == data.learner_id).scalar_subquery()
    if data.collector_kind == "authorised_person":
        pickup = select(AuthorisedPickup.id).where(
            AuthorisedPickup.id == data.collector_ref_id,
            AuthorisedPickup.learner_person_id == person,
            AuthorisedPickup.valid_from <= today,
            or_(AuthorisedPickup.valid_to.is_(None), AuthorisedPickup.valid_to >= today),
        )
        return await db.scalar(pickup) is not None
    # The reference may be the relationship, the guardian's role profile or the person.
    profile = select(RoleProfile.person_id).where(
        RoleProfile.kind == "guardian", RoleProfile.id == data.collector_ref_id
    )
    links = select(GuardianRelationship.pickup_right).where(
        GuardianRelationship.learner_person_id == person,
        or_(
            GuardianRelationship.id == data.collector_ref_id,
            GuardianRelationship.guardian_person_id == data.collector_ref_id,
            GuardianRelationship.guardian_person_id.in_(profile),
        ),
        GuardianRelationship.effective_from <= today,
        or_(GuardianRelationship.effective_to.is_(None), GuardianRelationship.effective_to >= today),
    )
    rights = (await db.scalars(links)).all()
    return bool(rights) and all(right == "allowed" for right in rights)


async def request_pass(writer: Writer, data: OutPassIn, cipher: FieldCipher, row_id: str) -> OutPass:
    db = writer.auth.ctx.db
    await request_scope(writer, data.learner_id)
    if await db.scalar(select(OutPass.id).where(OutPass.id == row_id)) is not None:
        raise conflict()
    if data.collector_kind in ("guardian", "authorised_person") and not await _may_collect(writer, data):
        raise not_found()
    try:
        sealed = await cipher.encrypt(key_name(writer.tenant_id, "field_health"), "out_passes.reason", data.reason)
    except KeyDestroyed:
        raise conflict() from None
    now = datetime.now(UTC)
    row = OutPass(
        id=row_id,
        tenant_id=writer.tenant_id,
        reason=sealed,
        status="requested",
        guardian_approved_at=None,
        decided_by_staff_profile_id=None,
        decided_at=None,
        left_at=None,
        returned_at=None,
        created_at=now,
        updated_at=now,
        **data.model_dump(exclude={"reason"}),
    )
    db.add(row)
    await writer.audit(
        "outPass",
        row.id,
        *(info.alias or name for name, info in OutPassOut.model_fields.items() if name != "reason"),
    )
    return row


async def guardian_scope(writer: Writer, row: OutPass) -> None:
    if not await guardian(writer, await writer.get(Learner, row.learner_id)):
        raise not_found()


async def approve_guardian(writer: Writer, row: OutPass) -> OutPass:
    await guardian_scope(writer, row)
    if row.status != "requested" or row.guardian_approved_at is not None:
        raise conflict()
    now = datetime.now(UTC)
    if now < row.created_at:
        raise invalid_field("updatedAt")
    row.guardian_approved_at = row.updated_at = now
    await writer.audit("outPass", row.id, "guardianApprovedAt", "updatedAt")
    return row


async def decide(writer: Writer, row: OutPass, data: OutPassDecisionIn) -> OutPass:
    if data.decision == "approved" and row.guardian_approved_at is None:
        db = writer.auth.ctx.db
        birth = await db.scalar(
            select(Person.date_of_birth)
            .join(Learner, Learner.person_id == Person.id)
            .where(Learner.id == row.learner_id)
        )
        today = await tenant_today(writer.auth)
        cutoff = f"{today.year - 18:04d}{today.isoformat()[4:]}"
        if birth is None or birth.isoformat() > cutoff:
            raise conflict()
    now = datetime.now(UTC)
    if now < row.created_at:
        raise invalid_field("updatedAt")
    row.status = data.decision
    row.decided_at = row.updated_at = now
    row.decided_by_staff_profile_id = writer.staff_id
    await writer.audit("outPass", row.id, "status", "decidedAt", "decidedByStaffProfileId", "updatedAt")
    return row
