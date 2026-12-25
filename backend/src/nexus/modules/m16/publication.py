"""Publish exactly the class draft reviewed by the manager."""

from datetime import UTC, datetime

from sqlalchemy import select

from nexus.core.permissions import Authorized
from nexus.modules.m01.places import allowed_at, in_places
from nexus.modules.m02.service import audit, not_found
from nexus.modules.m15.models import ClassGroup, SubjectOffering
from nexus.modules.m15.writes import conflict
from nexus.modules.m16.models import TimetableSlot
from nexus.modules.m16.schemas import Drafts, PrintIn, PublishIn, TimetableSlotOut
from nexus.modules.m16.service import MANAGE, is_staff, timetable_lock, validate_slot


async def drafts(auth: Authorized, group: str) -> Drafts:
    db = auth.ctx.db
    place = await db.get(ClassGroup, group)
    if (
        not place
        or not await is_staff(auth)
        or not await allowed_at(auth, MANAGE, place.institution_id, place.campus_id)
    ):
        raise not_found()
    ids = await db.scalars(
        select(TimetableSlot.id)
        .join(SubjectOffering, SubjectOffering.id == TimetableSlot.subject_offering_id)
        .where(SubjectOffering.class_group_id == group, ~TimetableSlot.published)
        .order_by(TimetableSlot.id)
    )
    return Drafts(ids=list(ids))


async def publish(auth: Authorized, group: str, data: PublishIn) -> Drafts:
    await timetable_lock(auth)
    expected = await drafts(auth, group)
    if sorted(data.ids) != expected.ids:
        raise conflict("ids", "Review the latest draft")
    rows = (
        await auth.ctx.db.scalars(select(TimetableSlot).where(TimetableSlot.id.in_(data.ids)).with_for_update())
    ).all()
    for row in rows:
        await validate_slot(auth, TimetableSlotOut.model_validate(row, from_attributes=True), row.id)
        row.published = True
        row.updated_at = datetime.now(UTC)
        await audit(auth, "m16.timetableSlot.published", "timetableSlot", row.id, ["published"])
    return expected


async def paper(auth: Authorized, data: PrintIn) -> list[TimetableSlotOut]:
    if not await is_staff(auth):
        raise not_found()
    query = (
        select(TimetableSlot)
        .join(SubjectOffering, SubjectOffering.id == TimetableSlot.subject_offering_id)
        .join(ClassGroup, ClassGroup.id == SubjectOffering.class_group_id)
        .where(
            TimetableSlot.published,
            in_places(auth, "m16.timetable.read", ClassGroup.institution_id, ClassGroup.campus_id),
        )
    )
    if data.kind == "room":
        query = query.where(TimetableSlot.room_id == data.id)
    elif data.kind == "staff":
        query = query.where(TimetableSlot.staff_profile_ids.any_() == data.id)
    else:
        query = query.where(ClassGroup.id == data.id)
    rows = (
        await auth.ctx.db.scalars(
            query.order_by(TimetableSlot.weekday, TimetableSlot.start, TimetableSlot.id).limit(501)
        )
    ).all()
    if not rows:
        raise not_found()
    if len(rows) > 500:
        raise conflict("id", "Too many slots")
    await audit(auth, "m16.timetable.printed", "timetable", data.id, ["kind"])
    return [TimetableSlotOut.model_validate(r, from_attributes=True) for r in rows]
