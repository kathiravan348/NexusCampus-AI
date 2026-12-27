"""Read-only M63 service desk routes."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.ordering import ranked
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import read_page
from nexus.modules.m50.service import sealed_page
from nexus.modules.m63 import service
from nexus.modules.m63.models import ServiceCatalogueItem, ServiceDeskAiSuggestion, ServiceRequest, ServiceRequestEvent
from nexus.modules.m63.schemas import (
    ServiceCatalogueItemOut,
    ServiceDeskAiSuggestionOut,
    ServiceRequestEventOut,
    ServiceRequestOut,
    trim_service_text,
)
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m63"])
Read = Annotated[Authorized, Depends(require(service.READ, "M63"), scope="function")]
Manage = Annotated[Authorized, Depends(require(service.MANAGE, "M63"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]
RequestFilter = Annotated[str | None, Query(alias="serviceRequestId")]


@router.get("/service-catalogue-items")
async def catalogue(auth: Read, page: Paging) -> Page[ServiceCatalogueItemOut]:
    statement = select(ServiceCatalogueItem).order_by(ServiceCatalogueItem.id)
    return await read_page(auth, statement, ServiceCatalogueItemOut, page)


@router.get("/service-requests")
async def requests(auth: Read, page: Paging, cipher: Cipher) -> Page[ServiceRequestOut]:
    statement = service.visible_requests(auth).order_by(
        ranked(ServiceRequest.status, ("open", "in_progress", "waiting")),
        ServiceRequest.created_at.desc(),
        ServiceRequest.id,
    )
    return await sealed_page(auth, statement, page, cipher, service.request_out)


@router.get("/service-requests/{request_id}")
async def request(auth: Read, request_id: str, cipher: Cipher) -> ServiceRequestOut:
    return await service.request_out(await service.visible_request(auth, request_id), cipher)


@router.get("/service-request-events")
async def events(
    auth: Read, page: Paging, cipher: Cipher, request_id: RequestFilter = None
) -> Page[ServiceRequestEventOut]:
    statement = await service.visible_events(auth, trim_service_text(request_id or "") or None)
    return await sealed_page(auth, statement.order_by(ServiceRequestEvent.id), page, cipher, service.event_out)


@router.get("/service-desk-ai-suggestions")
async def suggestions(
    auth: Manage, page: Paging, cipher: Cipher, request_id: RequestFilter = None
) -> Page[ServiceDeskAiSuggestionOut]:
    statement = await service.visible_suggestions(auth, trim_service_text(request_id or "") or None)
    return await sealed_page(auth, statement.order_by(ServiceDeskAiSuggestion.id), page, cipher, service.suggestion_out)
