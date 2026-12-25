"""Online session lifecycle. Marks and transitions take the same session row lock."""

from datetime import UTC, datetime

from sqlalchemy import func, or_, select

from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m02.service import audit
from nexus.modules.m15.models import ClassGroup, SubjectOffering
from nexus.modules.m15.places import classes_at
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict
from nexus.modules.m16.models import TimetableSlot
from nexus.modules.m17.models import AttendanceMark, AttendanceSession
from nexus.modules.m17.schemas import AttendanceSessionOut, SessionIn
from nexus.modules.m17.service import MARK, active_staff, not_found, roster_of, session_of, stored


async def create(auth: Authorized, data: SessionIn) -> AttendanceSessionOut:
    db = auth.ctx.db
    staff = await active_staff(auth)
    group = await db.get(ClassGroup, data.class_group_id)
    if not group or await db.scalar(classes_at(auth, MARK).where(ClassGroup.id == group.id)) is None:
        raise not_found()
    slot = data.timetable_slot_id
    if slot is not None and not await db.scalar(
        select(TimetableSlot.id)
        .join(SubjectOffering, SubjectOffering.id == TimetableSlot.subject_offering_id)
        .where(
            TimetableSlot.id == slot,
            TimetableSlot.published,
            SubjectOffering.class_group_id == group.id,
            TimetableSlot.academic_year_id == group.academic_year_id,
            TimetableSlot.weekday == data.date.isoweekday(),
            TimetableSlot.effective_from <= data.date,
            or_(TimetableSlot.effective_to.is_(None), TimetableSlot.effective_to >= data.date),
        )
    ):
        raise invalid("timetableSlotId", "Select a published period for that day")
    tenant = auth.ctx.tenant.tenant_id
    mode = "period" if slot else "daily"
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtext(f"m17:{tenant}:{group.id}:{data.date}"))))
    if await db.scalar(
        select(AttendanceSession.id).where(
            AttendanceSession.class_group_id == group.id,
            AttendanceSession.date == data.date,
            AttendanceSession.mode == mode,
            AttendanceSession.timetable_slot_id == slot,
        )
    ):
        raise conflict("date", "Session already exists")
    row = AttendanceSession(
        id=new_id("ats"),
        tenant_id=tenant,
        institution_id=group.institution_id,
        mode=mode,
        date=data.date,
        class_group_id=group.id,
        timetable_slot_id=slot,
        taken_by_staff_profile_id=staff,
        status="open",
    )
    if not await roster_of(auth, row):
        raise invalid("date", "Empty roster")
    db.add(row)
    await db.flush()
    await audit(
        auth, "m17.attendanceSession.created", "attendanceSession", row.id, ["classGroupId", "date", "timetableSlotId"]
    )
    return stored(AttendanceSessionOut, row)


async def advance(auth: Authorized, session_id: str, *, lock: bool) -> AttendanceSessionOut:
    await active_staff(auth)
    row = await session_of(auth, session_id, writing=True)
    if not row.class_group_id:
        raise not_found()
    if row.status != ("submitted" if lock else "open"):
        raise conflict("status", "Session changed")
    db = auth.ctx.db
    if not lock:
        roster = {entry.learner_id for entry in await roster_of(auth, row)}
        marked = set(await db.scalars(select(AttendanceMark.learner_id).where(AttendanceMark.session_id == row.id)))
        if not roster or not roster.issubset(marked):
            raise conflict("status", "Mark the whole roster first")
        row.submitted_at = datetime.now(UTC)
    row.status = "locked" if lock else "submitted"
    row.updated_at = datetime.now(UTC)
    await db.flush()
    await audit(
        auth,
        f"m17.attendanceSession.{row.status}",
        "attendanceSession",
        row.id,
        ["status"] if lock else ["status", "submittedAt"],
    )
    return stored(AttendanceSessionOut, row)
