"""Read-only M59 facilities routes."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import case, func, select

from nexus.core.ordering import ranked
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import forbidden, read_page
from nexus.modules.m59 import service
from nexus.modules.m59.models import FacilityBooking, MaintenanceAiTriage, MaintenancePlan, MaintenanceTicket
from nexus.modules.m59.schemas import (
    FacilityBookingOut,
    MaintenanceAiTriageOut,
    MaintenancePlanOut,
    MaintenanceTicketOut,
)

router = APIRouter(prefix="/api/v1", tags=["m59"])
Entitled = Annotated[Authorized, Depends(require(None, "M59"), scope="function")]
BookingRead = Annotated[Authorized, Depends(require(service.BOOKING_READ, "M59"), scope="function")]
Manage = Annotated[Authorized, Depends(require(service.MANAGE, "M59"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
TicketFilter = Annotated[str | None, Query(alias="ticketId")]


def _ticket_reader(auth: Entitled) -> Authorized:
    if not (auth.grants.has(service.MANAGE) or auth.grants.has(service.TICKET_CREATE)):
        raise forbidden()
    return auth


TicketRead = Annotated[Authorized, Depends(_ticket_reader)]


@router.get("/facility-bookings")
async def bookings(auth: BookingRead, page: Paging) -> Page[FacilityBookingOut]:
    """Requests first, then what is next, then what is over, the latest first."""
    model, ahead = FacilityBooking, FacilityBooking.ends_at >= func.now()
    statement = service.bookings(auth).order_by(
        ranked(model.status, ("requested",)),
        ahead.desc(),
        case((ahead, model.starts_at)).asc(),
        model.starts_at.desc(),
        model.id,
    )
    return await read_page(auth, statement, FacilityBookingOut, page)


@router.get("/maintenance-tickets")
async def tickets(auth: TicketRead, page: Paging) -> Page[MaintenanceTicketOut]:
    """Open ones first, by how urgent they are, then the newest."""
    model = MaintenanceTicket
    done = ranked(model.status, ("open", "assigned", "in_progress", "on_hold"))
    urgent = case((done == 0, ranked(model.priority, ("urgent",), ("high",), ("normal",))), else_=0)
    statement = service.tickets(auth).order_by(done, urgent, model.reported_at.desc(), model.id)
    return await read_page(auth, statement, MaintenanceTicketOut, page)


@router.get("/maintenance-tickets/{ticket_id}")
async def ticket(auth: TicketRead, ticket_id: str) -> MaintenanceTicketOut:
    return MaintenanceTicketOut.model_validate(await service.ticket(auth, ticket_id), from_attributes=True)


@router.get("/maintenance-plans")
async def plans(auth: Manage, page: Paging) -> Page[MaintenancePlanOut]:
    """What is due next comes first; plans that have stopped come last."""
    order = MaintenancePlan.active.desc(), MaintenancePlan.next_due_on, MaintenancePlan.id
    return await read_page(auth, select(MaintenancePlan).order_by(*order), MaintenancePlanOut, page)


@router.get("/maintenance-ai-triages")
async def triages(auth: Manage, page: Paging, ticket_id: TicketFilter = None) -> Page[MaintenanceAiTriageOut]:
    statement = select(MaintenanceAiTriage).order_by(MaintenanceAiTriage.id)
    if matched := (ticket_id or "").strip():
        await service.ticket(auth, matched)
        statement = statement.where(MaintenanceAiTriage.ticket_id == matched)
    return await read_page(auth, statement, MaintenanceAiTriageOut, page)
