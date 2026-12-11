"""Apply facilities writes and serialize changes to bookings and maintenance tickets."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import Select, or_, select, text
from sqlalchemy.dialects.postgresql import insert

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m16.models import Room, TimetableSlot
from nexus.modules.m47.service import _today, conflict, not_found
from nexus.modules.m50.writes import timestamp
from nexus.modules.m57.models import Asset
from nexus.modules.m59.models import FacilityBooking, MaintenanceAiTriage, MaintenanceTicket
from nexus.modules.m59.schemas import FacilityBookingOut, MaintenanceAiTriageOut, MaintenanceTicketOut
from nexus.modules.m59.service import bookings, tickets

if TYPE_CHECKING:
    from nexus.modules.m59.write_router import BookingDecisionIn, BookingIn, TicketIn, TicketStatusIn, TriageDecisionIn


_STATUS_SOURCES = {
    "assigned": ("open", "assigned", "in_progress", "on_hold"),
    "in_progress": ("assigned", "on_hold"),
    "on_hold": ("in_progress",),
    "resolved": ("in_progress", "on_hold"),
    "closed": ("resolved",),
}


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
        return await self._find(bookings(self.auth).where(FacilityBooking.id == booking_id), booking_id, lock=lock)

    async def ticket(self, ticket_id: str, *, lock: bool = False) -> MaintenanceTicket:
        return await self._find(tickets(self.auth).where(MaintenanceTicket.id == ticket_id), ticket_id, lock=lock)

    async def triage(self, triage_id: str, *, lock: bool = False) -> MaintenanceAiTriage:
        statement = select(MaintenanceAiTriage).where(MaintenanceAiTriage.id == triage_id)
        return await self._find(statement, triage_id, lock=lock)

    async def _find[Row](self, statement: Select[Row], row_id: str, *, lock: bool) -> Row:
        if "\x00" in row_id:
            raise not_found()
        if lock:
            statement = statement.with_for_update().execution_options(populate_existing=True)
        row = await self.auth.ctx.db.scalar(statement)
        if row is None:
            raise not_found()
        return row

    async def finish(self, row: FacilityBooking, action: str, *fields: str) -> FacilityBookingOut:
        await self.audit("booking", action, "facilityBooking", row.id, *fields)
        return FacilityBookingOut.model_validate(row, from_attributes=True)

    async def audit(self, resource: str, action: str, target: str, row_id: str, *fields: str) -> None:
        ctx = self.auth.ctx
        await ctx.db.flush()
        await record_audit(
            ctx.db,
            ctx.tenant,
            AuditInput(
                action=f"m59.{resource}.{action}",
                actor_kind="user",
                actor_id=ctx.user_id,
                target_type=target,
                target_id=row_id,
                changes=changes(*fields),
            ),
        )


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


async def _reported_ticket(writer: Writer, client_id: UUID) -> MaintenanceTicket | None:
    ctx = writer.auth.ctx
    row = await ctx.db.scalar(select(MaintenanceTicket).where(MaintenanceTicket.client_id == client_id))
    if row is not None and row.reported_by_person_id != ctx.person_id:
        raise not_found()
    return row


async def raise_ticket(writer: Writer, data: TicketIn, *, replay: bool) -> tuple[MaintenanceTicket, bool]:
    prior = await _reported_ticket(writer, data.client_id)
    if prior is not None:
        return prior, False
    if replay:
        raise not_found()

    ctx = writer.auth.ctx
    institution_id = await ctx.db.scalar(select(Institution.id).order_by(Institution.id).limit(1))
    if institution_id is None:
        raise not_found()
    if data.room_id is not None:
        room = await ctx.db.get(Room, data.room_id)
        if room is None or room.institution_id != institution_id:
            raise invalid("roomId")
    if data.asset_id is not None:
        asset = await ctx.db.get(Asset, data.asset_id)
        if asset is None or asset.institution_id != institution_id:
            raise invalid("assetId")
    now = datetime.now(UTC)
    if data.reported_at > now:
        raise invalid("reportedAt")

    statement = insert(MaintenanceTicket).values(
        **data.model_dump(),
        id=str(uuid4()),
        tenant_id=ctx.tenant.tenant_id,
        institution_id=institution_id,
        photo_file_ids=[],
        reported_by_person_id=ctx.person_id,
        status="open",
        created_at=now,
        updated_at=now,
    )
    row = await ctx.db.scalar(
        statement.on_conflict_do_nothing(index_elements=["tenant_id", "client_id"]).returning(MaintenanceTicket)
    )
    if row is None:
        # The uniqueness constraint serializes concurrent submissions with distinct keys.
        prior = await _reported_ticket(writer, data.client_id)
        if prior is None:
            raise conflict()
        return prior, False
    await writer.audit("ticket", "raise", "maintenanceTicket", row.id, *data.model_dump(by_alias=True), "status")
    return row, True


async def _active_staff(writer: Writer, staff_id: str) -> bool:
    today = await _today(writer.auth)
    profile = await writer.auth.ctx.db.scalar(
        select(RoleProfile.id).where(
            RoleProfile.id == staff_id,
            RoleProfile.kind == "staff",
            RoleProfile.status == "active",
            RoleProfile.effective_from <= today,
            or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= today),
        )
    )
    return profile is not None


async def set_ticket_status(writer: Writer, row: MaintenanceTicket, data: TicketStatusIn) -> MaintenanceTicketOut:
    if row.status not in _STATUS_SOURCES[data.status]:
        raise conflict()
    assignee = data.assigned_to_staff_profile_id
    if assignee is not None and not await _active_staff(writer, assignee):
        raise invalid("assignedToStaffProfileId")
    if data.status == "assigned":
        row.assigned_to_staff_profile_id = assignee
    if data.status != "on_hold" and row.assigned_to_staff_profile_id is None:
        raise conflict()
    row.status = data.status
    row.updated_at = timestamp(row.updated_at)
    fields = ["status"]
    if data.status == "assigned":
        fields.append("assignedToStaffProfileId")
    if data.status == "resolved":
        row.resolved_at = row.updated_at
        row.resolution_note = data.resolution_note
        fields.extend(("resolvedAt", "resolutionNote"))
    await writer.audit("ticket", "status", "maintenanceTicket", row.id, *fields)
    return MaintenanceTicketOut.model_validate(row, from_attributes=True)


async def decide_triage(writer: Writer, row: MaintenanceAiTriage, data: TriageDecisionIn) -> MaintenanceAiTriageOut:
    ticket = await writer.ticket(row.ticket_id, lock=True)
    if row.decision != "pending" or ticket.status in ("resolved", "closed"):
        raise conflict()
    row.decision = data.decision
    row.final_category = data.final_category
    row.final_priority = data.final_priority
    row.decided_by_staff_profile_id = writer.staff_id
    row.decided_at = timestamp(row.created_at, ticket.updated_at)
    if data.decision != "rejected":
        ticket.category = data.final_category or row.suggested_category
        ticket.priority = data.final_priority or row.suggested_priority
        ticket.updated_at = row.decided_at
        await writer.audit("ticket", "applyTriage", "maintenanceTicket", ticket.id, "category", "priority")
    fields = (*data.model_dump(by_alias=True), "decidedByStaffProfileId", "decidedAt")
    await writer.audit("triage", "decide", "maintenanceAiTriage", row.id, *fields)
    return MaintenanceAiTriageOut.model_validate(row, from_attributes=True)
