"""Online M16 setup. Serialize duplicate checks within an institution."""

from sqlalchemy import func, select

from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Campus
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.service import audit, not_found
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict
from nexus.modules.m16.models import BellSchedule, Room
from nexus.modules.m16.schemas import BellScheduleIn, BellScheduleOut, RoomIn, RoomOut


async def lock(auth: Authorized, institution: str, campus: str | None) -> None:
    db = auth.ctx.db
    if not await allowed_at(auth, "m16.timetable.manage", institution, campus):
        raise not_found()
    if campus is not None and not await db.scalar(
        select(Campus.id).where(Campus.id == campus, Campus.institution_id == institution)
    ):
        raise invalid("campusId", "Unknown campus")
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtext("m16.setup:" + institution))))


async def room(auth: Authorized, data: RoomIn) -> RoomOut:
    db = auth.ctx.db
    if any(not v.isprintable() for v in [data.name, data.institution_id, data.campus_id or ""]):
        raise invalid("name", "Invalid field")
    await lock(auth, data.institution_id, data.campus_id)
    if await db.scalar(
        select(Room.id).where(Room.institution_id == data.institution_id, func.lower(Room.code) == data.code.lower())
    ):
        raise conflict("code", "Room code taken")
    row = Room(id=new_id("rom"), tenant_id=auth.ctx.tenant.tenant_id, active=True, **data.model_dump())
    db.add(row)
    await db.flush()
    await audit(auth, "m16.room.created", "room", row.id, list(data.model_dump(by_alias=True)))
    return RoomOut.model_validate(row, from_attributes=True)


async def bells(auth: Authorized, data: BellScheduleIn) -> BellScheduleOut:
    db = auth.ctx.db
    if not all(v.isprintable() for v in [data.name, data.institution_id, *(p.label for p in data.periods)]):
        raise invalid("name", "Invalid field")
    await lock(auth, data.institution_id, None)
    if await db.scalar(
        select(BellSchedule.id).where(
            BellSchedule.institution_id == data.institution_id, func.lower(BellSchedule.name) == func.lower(data.name)
        )
    ):
        raise conflict("name", "Schedule name taken")
    row = BellSchedule(
        id=new_id("bel"),
        tenant_id=auth.ctx.tenant.tenant_id,
        institution_id=data.institution_id,
        name=data.name,
        periods=[p.model_dump(by_alias=True) for p in data.periods],
    )
    db.add(row)
    await db.flush()
    await audit(auth, "m16.bellSchedule.created", "bellSchedule", row.id, ["institutionId", "name", "periods"])
    return BellScheduleOut.model_validate(row, from_attributes=True)
