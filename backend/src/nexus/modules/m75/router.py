"""M75 reads. No answer holds a secret. Clients and webhooks need their own manage right (D241)."""

from typing import Annotated, get_args

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m02.schemas import PermissionOut
from nexus.modules.m47.service import read_page
from nexus.modules.m75 import service, setup
from nexus.modules.m75.models import ApiClient, Connection, Delivery, Mapping, Suggestion, SyncJob, Webhook
from nexus.modules.m75.schemas import (
    ApiClientOut,
    ClientStatus,
    ConnectionOut,
    Decision,
    DeliveryOut,
    DeliveryStatus,
    JobStatus,
    Kind,
    MappingOut,
    MappingSetOut,
    SuggestionOut,
    SyncJobOut,
    WebhookOut,
    WebhookStatus,
)
from nexus.modules.online import filter_value, out, own_filter, own_row, read_any

router = APIRouter(prefix="/api/v1", tags=["m75"])
Read = Annotated[Authorized, Depends(read_any("M75", service.READ, service.MANAGE), scope="function")]
Manage = Annotated[Authorized, Depends(require(service.MANAGE, "M75"), scope="function")]
Clients = Annotated[Authorized, Depends(require(service.CLIENTS, "M75"), scope="function")]
Hooks = Annotated[Authorized, Depends(require(service.WEBHOOKS, "M75"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
ConnectionId = Annotated[str | None, Query(alias="connectionId")]


@router.get("/integration-connections")
async def connections(auth: Read, page: Paging, kind: str | None = None) -> Page[ConnectionOut]:
    query = select(Connection).order_by(Connection.created_at.desc(), Connection.id)
    if (wanted := filter_value(kind, "kind", get_args(Kind))) is not None:
        query = query.where(Connection.kind == wanted)
    return await read_page(auth, query, ConnectionOut, page)


@router.get("/integration-sync-jobs")
async def sync_jobs(
    auth: Read, page: Paging, connection_id: ConnectionId = None, status: str | None = None
) -> Page[SyncJobOut]:
    query = select(SyncJob).order_by(SyncJob.created_at.desc(), SyncJob.id)
    if (row_id := await own_filter(auth, Connection, connection_id, "connectionId")) is not None:
        query = query.where(SyncJob.connection_id == row_id)
    if (wanted := filter_value(status, "status", get_args(JobStatus))) is not None:
        query = query.where(SyncJob.status == wanted)
    return await read_page(auth, query, SyncJobOut, page)


@router.get("/integration-mapping-sets")
async def mapping_sets(auth: Read, page: Paging, connection_id: ConnectionId = None) -> Page[MappingSetOut]:
    db = auth.ctx.db
    query = select(Mapping.connection_id).distinct().order_by(Mapping.connection_id)
    if (row_id := await own_filter(auth, Connection, connection_id, "connectionId")) is not None:
        query = query.where(Mapping.connection_id == row_id)
    total = (await db.execute(select(func.count()).select_from(query.order_by(None).subquery()))).scalar_one()
    ids = list(await db.scalars(query.limit(page.page_size).offset(page.offset)))
    rows = await db.scalars(
        select(Mapping).where(Mapping.connection_id.in_(ids)).order_by(Mapping.position, Mapping.id)
    )
    sets: dict[str, list[MappingOut]] = {item: [] for item in ids}
    for row in rows:
        sets[row.connection_id].append(out(MappingOut, row))
    return Page.of([MappingSetOut(connection_id=item, mappings=found) for item, found in sets.items()], total, page)


@router.get("/integration-mapping-suggestions")
async def suggestions(
    auth: Manage, page: Paging, connection_id: ConnectionId = None, decision: str | None = None
) -> Page[SuggestionOut]:
    query = select(Suggestion).order_by(Suggestion.created_at.desc(), Suggestion.id)
    if (row_id := await own_filter(auth, Connection, connection_id, "connectionId")) is not None:
        query = query.where(Suggestion.connection_id == row_id)
    if (wanted := filter_value(decision, "decision", get_args(Decision))) is not None:
        query = query.where(Suggestion.decision == wanted)
    return await read_page(auth, query, SuggestionOut, page)


@router.get("/api-clients")
async def api_clients(auth: Clients, page: Paging, status: str | None = None) -> Page[ApiClientOut]:
    query = select(ApiClient).order_by(ApiClient.created_at.desc(), ApiClient.id)
    if (wanted := filter_value(status, "status", get_args(ClientStatus))) is not None:
        query = query.where(ApiClient.status == wanted)
    return await read_page(auth, query, ApiClientOut, page)


@router.get("/api-client-scopes")
async def api_client_scopes(auth: Clients) -> list[PermissionOut]:
    """The rights this person may give to a client."""
    return [out_permission(item.code) for item in await service.grantable(auth)]


def out_permission(code: str) -> PermissionOut:
    found = service.BY_CODE[code]
    return PermissionOut(
        code=found.code, module_id=found.module_id, sensitive=found.sensitive, description_key=found.description_key
    )


@router.get("/webhook-subscriptions")
async def webhooks(auth: Hooks, page: Paging, status: str | None = None) -> Page[WebhookOut]:
    query = select(Webhook).order_by(Webhook.created_at.desc(), Webhook.id)
    if (wanted := filter_value(status, "status", get_args(WebhookStatus))) is not None:
        query = query.where(Webhook.status == wanted)
    return await read_page(auth, query, WebhookOut, page)


@router.get("/webhook-deliveries")
async def deliveries(
    auth: Hooks,
    page: Paging,
    subscription_id: Annotated[str | None, Query(alias="subscriptionId")] = None,
    status: str | None = None,
) -> Page[DeliveryOut]:
    query = select(Delivery).order_by(Delivery.created_at.desc(), Delivery.id)
    if (row_id := await own_filter(auth, Webhook, subscription_id, "subscriptionId")) is not None:
        query = query.where(Delivery.subscription_id == row_id)
    if (wanted := filter_value(status, "status", get_args(DeliveryStatus))) is not None:
        query = query.where(Delivery.status == wanted)
    return await read_page(auth, query, DeliveryOut, page)


@router.get("/integration-connections/{row_id}/setup")
async def connector_setup(auth: Manage, row_id: str) -> setup.Status:
    return await setup.status(auth, await own_row(auth, Connection, row_id))
