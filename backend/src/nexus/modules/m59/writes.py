"""Apply booking transitions and serialize availability checks per tenant and room."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING
from uuid import uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import select, text

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Institution
from nexus.modules.m16.models import Room, TimetableSlot
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m50.writes import timestamp
from nexus.modules.m59.models import FacilityBooking
from nexus.modules.m59.schemas import FacilityBookingOut
from nexus.modules.m59.service import bookings

if TYPE_CHECKING:
    from nexus.modules.m59.write_router import BookingDecisionIn, BookingIn


def invalid(*paths: str) -> ApiError:
    return ApiError(
        422,
        "invalid_request",
        "The request is not valid.",
        [ApiErrorDetail(path=path, message="Invalid facilities field") for path in paths],
    )


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    staff_id: str

    async def booking(self, booking_id: str, *, lock: bool = False) -> FacilityBooking:
        if "\x00" in booking_id:
            raise not_found()
        statement = bookings(self.auth).where(FacilityBooking.id == booking_id)
        if lock:
            statement = statement.with_for_update().execution_options(populate_existing=True)
        row = await self.auth.ctx.db.scalar(statement)
        if row is None:
            raise not_found()
        return row

    async def finish(self, row: FacilityBooking, action: str, *fields: str) -> FacilityBookingOut:
        ctx = self.auth.ctx
        await ctx.db.flush()
        await record_audit(
            ctx.db,
            ctx.tenant,
            AuditInput(
                action=f"m59.booking.{action}",
                actor_kind="user",
                actor_id=ctx.user_id,
                target_type="facilityBooking",
                target_id=row.id,
                changes=changes(*fields),
            ),
        )
        return FacilityBookingOut.model_validate(row, from_attributes=True)


async def require_free_room(writer: Writer, row: FacilityBooking) -> None:
    ctx = writer.auth.ctx
    await ctx.db.execute(
        text("SELECT pg_advisory_xact_lock(hashtext(:key))"),
        {"key": f"m59.room:{ctx.tenant.tenant_id}:{row.room_id}"},
    )
    overlap = select(FacilityBooking.id).where(
        FacilityBooking.room_id == row.room_id,
        FacilityBooking.id != row.id,
        FacilityBooking.status == "confirmed",
        FacilityBooking.starts_at < row.ends_at,
        row.starts_at < FacilityBooking.ends_at,
    )
    if await ctx.db.scalar(overlap.limit(1)) is not None:
        raise conflict()

    slots = (await ctx.db.scalars(select(TimetableSlot).where(TimetableSlot.room_id == row.room_id))).all()
    if not slots:
        return
    zone = await ctx.db.scalar(select(Institution.time_zone).join(Room).where(Room.id == row.room_id))
    if zone is None:
        raise not_found()
    local_zone = ZoneInfo(zone)
    minute = row.starts_at.astimezone(UTC).replace(second=0, microsecond=0)
    day = None
    day_slots: list[TimetableSlot] = []
    # Walk UTC so repeated local minutes are checked twice and skipped minutes never match.
    while minute < row.ends_at:
        local = minute.astimezone(local_zone)
        if local.date() != day:
            day = local.date()
            day_slots = [
                slot
                for slot in slots
                if slot.weekday == day.isoweekday()
                and slot.effective_from <= day
                and (slot.effective_to is None or day <= slot.effective_to)
            ]
        clock = local.strftime("%H:%M")
        if any(slot.start <= clock < slot.end for slot in day_slots):
            raise conflict()
        if row.ends_at - minute <= timedelta(minutes=1):
            break
        minute += timedelta(minutes=1)


async def request_booking(writer: Writer, data: BookingIn) -> FacilityBookingOut:
    ctx = writer.auth.ctx
    room = await ctx.db.get(Room, data.room_id)
    if room is None or not room.active:
        raise invalid("roomId")
    now = datetime.now(UTC)
    if data.starts_at < now:
        raise invalid("startsAt")
    if data.attendees is not None and room.capacity is not None and data.attendees > room.capacity:
        raise invalid("attendees")
    row = FacilityBooking(
        id=str(uuid4()),
        tenant_id=ctx.tenant.tenant_id,
        room_id=room.id,
        booked_by_person_id=ctx.person_id,
        purpose=data.purpose,
        starts_at=data.starts_at,
        ends_at=data.ends_at,
        attendees=data.attendees,
        status="requested",
        created_at=now,
        updated_at=now,
    )
    await require_free_room(writer, row)
    ctx.db.add(row)
    return await writer.finish(row, "request", "roomId", "purpose", "startsAt", "endsAt", "attendees", "status")


async def decide_booking(writer: Writer, row: FacilityBooking, data: BookingDecisionIn) -> FacilityBookingOut:
    if row.status != "requested":
        raise conflict()
    if data.decision == "confirmed":
        await require_free_room(writer, row)
    row.status = data.decision
    row.decided_by_staff_profile_id = writer.staff_id
    row.decided_at = row.updated_at = timestamp(row.updated_at)
    row.rejection_note = data.rejection_note
    return await writer.finish(row, "decide", "status", "decidedAt", "decidedByStaffProfileId", "rejectionNote")


async def cancel_booking(writer: Writer, row: FacilityBooking) -> FacilityBookingOut:
    if row.status not in ("requested", "confirmed") or row.ends_at <= datetime.now(UTC):
        raise conflict()
    row.status = "cancelled"
    row.decided_by_staff_profile_id = None
    row.decided_at = None
    row.rejection_note = None
    row.updated_at = timestamp(row.updated_at)
    return await writer.finish(row, "cancel", "status", "decidedAt", "decidedByStaffProfileId", "rejectionNote")
