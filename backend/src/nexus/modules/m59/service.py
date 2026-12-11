"""Apply actor scoping on top of the active tenant's RLS context."""

from sqlalchemy import Select, select

from nexus.core.permissions import Authorized
from nexus.modules.m47.service import not_found
from nexus.modules.m59.models import FacilityBooking, MaintenanceTicket

BOOKING_READ = "m59.booking.read"
TICKET_CREATE = "m59.ticket.create"
MANAGE = "m59.facility.manage"


def bookings(auth: Authorized) -> Select[FacilityBooking]:
    statement = select(FacilityBooking)
    if auth.grants.has(MANAGE):
        return statement
    return statement.where(FacilityBooking.booked_by_person_id == auth.ctx.person_id)


def tickets(auth: Authorized) -> Select[MaintenanceTicket]:
    statement = select(MaintenanceTicket)
    if auth.grants.has(MANAGE):
        return statement
    return statement.where(MaintenanceTicket.reported_by_person_id == auth.ctx.person_id)


async def ticket(auth: Authorized, ticket_id: str) -> MaintenanceTicket:
    row = await auth.ctx.db.scalar(tickets(auth).where(MaintenanceTicket.id == ticket_id))
    if row is None:
        raise not_found()
    return row
