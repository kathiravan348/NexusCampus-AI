"""Read-only M59 facilities routes."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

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
    return await read_page(auth, service.bookings(auth).order_by(FacilityBooking.id), FacilityBookingOut, page)


@router.get("/maintenance-tickets")
async def tickets(auth: TicketRead, page: Paging) -> Page[MaintenanceTicketOut]:
    return await read_page(auth, service.tickets(auth).order_by(MaintenanceTicket.id), MaintenanceTicketOut, page)


@router.get("/maintenance-tickets/{ticket_id}")
async def ticket(auth: TicketRead, ticket_id: str) -> MaintenanceTicketOut:
    return MaintenanceTicketOut.model_validate(await service.ticket(auth, ticket_id), from_attributes=True)


@router.get("/maintenance-plans")
async def plans(auth: Manage, page: Paging) -> Page[MaintenancePlanOut]:
    return await read_page(auth, select(MaintenancePlan).order_by(MaintenancePlan.id), MaintenancePlanOut, page)


@router.get("/maintenance-ai-triages")
async def triages(auth: Manage, page: Paging, ticket_id: TicketFilter = None) -> Page[MaintenanceAiTriageOut]:
    statement = select(MaintenanceAiTriage).order_by(MaintenanceAiTriage.id)
    if matched := (ticket_id or "").strip():
        await service.ticket(auth, matched)
        statement = statement.where(MaintenanceAiTriage.ticket_id == matched)
    return await read_page(auth, statement, MaintenanceAiTriageOut, page)
