"""M53 catalogue writes."""

from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m01.models import Campus
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m53 import service
from nexus.modules.m53.models import (
    AllocationSuggestion,
    BedAllocation,
    HostelBlock,
    HostelBlockWarden,
    HostelRoom,
    MessSubscription,
    OutPass,
)
from nexus.modules.m53.schemas import (
    AllocationDecisionIn,
    BedAllocationEndIn,
    BedAllocationIn,
    BedAllocationOut,
    HostelBlockIn,
    HostelBlockOut,
    HostelRoomIn,
    HostelRoomOut,
    MessSubscriptionIn,
    MessSubscriptionOut,
)
from nexus.modules.m56.writes import Writer as AuditWriter
from nexus.modules.m60.service import tenant_today
from nexus.modules.m60.writes import _constraint_name, invalid_field


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    permission: str
    staff_id: str | None

    @property
    def tenant_id(self) -> str:
        return self.auth.ctx.tenant.tenant_id

    async def audit(self, target: str, row_id: str, *fields: str) -> None:
        await AuditWriter(self.auth, self.permission, self.staff_id).audit(target, row_id, *fields)

    async def get[
        Row: (
            Campus,
            Learner,
            RoleProfile,
            HostelBlock,
            HostelRoom,
            BedAllocation,
            MessSubscription,
            AllocationSuggestion,
            OutPass,
        )
    ](self, model: type[Row], row_id: str, *, lock: bool = False) -> Row:
        if "\x00" in row_id:
            raise not_found()
        stmt = select(model).where(model.id == row_id)
        if lock:
            stmt = stmt.with_for_update().execution_options(populate_existing=True)
        row = await self.auth.ctx.db.scalar(stmt)
        if row is None:
            raise not_found()
        return row

    async def serialize(self, scope: str) -> None:
        await self.auth.ctx.db.execute(
            select(func.pg_advisory_xact_lock(func.hashtextextended(f"m53:{self.tenant_id}:{scope}", 0)))
        )


async def save_block(writer: Writer, data: HostelBlockIn, row_id: str | None) -> HostelBlockOut:
    db = writer.auth.ctx.db
    await writer.get(Campus, data.campus_id)
    for staff_id in data.warden_staff_profile_ids:
        stmt = (await service.active_profiles(writer.auth)).where(
            RoleProfile.id == staff_id, RoleProfile.kind == "staff"
        )
        if await db.scalar(stmt) is None:
            raise not_found()
    row = (
        await writer.get(HostelBlock, row_id, lock=True)
        if row_id
        else HostelBlock(id=f"hostel-block-{uuid4()}", tenant_id=writer.tenant_id)
    )
    for name, value in data.model_dump(exclude={"warden_staff_profile_ids"}).items():
        setattr(row, name, value)
    if row_id is None:
        db.add(row)
    await db.flush()
    if row_id is not None:
        await db.execute(delete(HostelBlockWarden).where(HostelBlockWarden.block_id == row.id))
    db.add_all(
        [
            HostelBlockWarden(tenant_id=writer.tenant_id, block_id=row.id, position=i, staff_profile_id=staff_id)
            for i, staff_id in enumerate(data.warden_staff_profile_ids)
        ]
    )
    await db.flush()
    result = await service.block_out(writer.auth, row)
    await writer.audit("hostelBlock", row.id, *(data if row_id else result).model_dump(by_alias=True))
    return result


async def save_room(writer: Writer, data: HostelRoomIn, row_id: str | None) -> HostelRoom:
    db = writer.auth.ctx.db
    await writer.get(HostelBlock, data.block_id)
    row = (
        await writer.get(HostelRoom, row_id, lock=True)
        if row_id
        else HostelRoom(id=f"hostel-room-{uuid4()}", tenant_id=writer.tenant_id)
    )
    duplicate = select(HostelRoom.id).where(
        HostelRoom.block_id == data.block_id, HostelRoom.number == data.number, HostelRoom.id != row.id
    )
    if await db.scalar(duplicate) is not None:
        raise conflict()
    if (
        row_id is not None
        and await db.scalar(
            select(BedAllocation.id)
            .where(
                BedAllocation.room_id == row.id, BedAllocation.status == "active", BedAllocation.bed_number > data.beds
            )
            .limit(1)
        )
        is not None
    ):
        raise conflict()
    try:
        async with db.begin_nested():
            for name, value in data.model_dump().items():
                setattr(row, name, value)
            if row_id is None:
                db.add(row)
            await db.flush()
    except IntegrityError as exc:
        if _constraint_name(exc) == "uq_hostel_rooms_block_id_number":
            raise conflict() from None
        raise
    result = HostelRoomOut.model_validate(row, from_attributes=True)
    await writer.audit("hostelRoom", row.id, *(data if row_id else result).model_dump(by_alias=True))
    return row


async def allocate(writer: Writer, data: BedAllocationIn) -> BedAllocation:
    db = writer.auth.ctx.db
    room = await writer.get(HostelRoom, data.room_id, lock=True)
    await writer.get(Learner, data.learner_id)
    if not room.active:
        raise conflict()
    if data.bed_number > room.beds:
        raise invalid_field("bedNumber")
    duplicate = (
        select(BedAllocation.id)
        .where(
            BedAllocation.status == "active",
            or_(
                BedAllocation.learner_id == data.learner_id,
                (BedAllocation.room_id == data.room_id) & (BedAllocation.bed_number == data.bed_number),
            ),
        )
        .limit(1)
    )
    if await db.scalar(duplicate) is not None:
        raise conflict()
    row = BedAllocation(
        id=f"bed-allocation-{uuid4()}",
        tenant_id=writer.tenant_id,
        status="active",
        ended_reason=None,
        allocated_by_staff_profile_id=writer.staff_id,
        created_at=datetime.now(UTC),
        **data.model_dump(),
    )
    try:
        async with db.begin_nested():
            db.add(row)
            await db.flush()
    except IntegrityError as exc:
        if _constraint_name(exc) in (
            "uq_bed_allocations_active_learner_id",
            "uq_bed_allocations_active_room_id_bed_number",
        ):
            raise conflict() from None
        raise
    await writer.audit(
        "bedAllocation", row.id, *BedAllocationOut.model_validate(row, from_attributes=True).model_dump(by_alias=True)
    )
    return row


async def end(writer: Writer, row: BedAllocation, data: BedAllocationEndIn, cipher: FieldCipher) -> BedAllocation:
    day = row.to_date or await tenant_today(writer.auth)
    if day < row.from_date:
        raise invalid_field("toDate")
    try:
        sealed = await cipher.encrypt(
            key_name(writer.tenant_id, "tenant_data"), "bed_allocations.ended_reason", data.ended_reason
        )
    except KeyDestroyed:
        raise conflict() from None
    row.status = "ended"
    row.ended_reason = sealed
    row.to_date = day
    await writer.audit("bedAllocation", row.id, "status", "endedReason", "toDate")
    return row


async def allocated(writer: Writer, learner_id: str, block_id: str) -> bool:
    return (
        await writer.auth.ctx.db.scalar(service.boarders([block_id]).where(BedAllocation.learner_id == learner_id))
        is not None
    )


async def save_mess(writer: Writer, data: MessSubscriptionIn, row_id: str | None) -> MessSubscription:
    await writer.get(Learner, data.learner_id)
    await writer.get(HostelBlock, data.block_id)
    if not await allocated(writer, data.learner_id, data.block_id):
        raise conflict()
    row = (
        await writer.get(MessSubscription, row_id, lock=True)
        if row_id
        else MessSubscription(id=f"mess-subscription-{uuid4()}", tenant_id=writer.tenant_id)
    )
    for name, value in data.model_dump().items():
        setattr(row, name, value)
    if row_id is None:
        writer.auth.ctx.db.add(row)
    result = MessSubscriptionOut.model_validate(row, from_attributes=True)
    await writer.audit("messSubscription", row.id, *(data if row_id else result).model_dump(by_alias=True))
    return row


async def decide(writer: Writer, row: AllocationSuggestion, data: AllocationDecisionIn) -> AllocationSuggestion:
    now = datetime.now(UTC)
    if now < row.created_at:
        raise invalid_field("decidedAt")
    row.decision = data.decision
    row.decided_at = now
    row.decided_by_staff_profile_id = writer.staff_id
    await writer.audit("allocationSuggestion", row.id, "decision", "decidedAt", "decidedByStaffProfileId")
    return row
