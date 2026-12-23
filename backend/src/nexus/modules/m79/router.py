"""M79 reads (D245, D300): the campus servers of the tenant, their health, joining requests and sync conflicts."""

from typing import Annotated, Any, get_args

from fastapi import APIRouter, Depends, Query
from sqlalchemy import Select, select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized
from nexus.modules.m47.service import read_page
from nexus.modules.m79.models import EdgeConflict, EdgeEnrolment, EdgeHealth, EdgeNode
from nexus.modules.m79.schemas import (
    ConflictOut,
    ConflictStatus,
    EnrolmentOut,
    EnrolmentStatus,
    HealthOut,
    NodeOut,
    NodeStatus,
    SyncState,
)
from nexus.modules.online import filter_value, own_filter, read_any

READ, MANAGE, DECIDE, RESOLVE = (
    "m79.edge.read", "m79.edge.manage", "m79.enrolment.decide", "m79.conflicts.resolve",
)  # fmt: skip
router = APIRouter(prefix="/api/v1", tags=["m79"])
Reader = Annotated[Authorized, Depends(read_any("M79", READ, MANAGE, DECIDE, RESOLVE), scope="function")]
HealthReader = Annotated[Authorized, Depends(read_any("M79", READ, MANAGE), scope="function")]
JoinReader = Annotated[Authorized, Depends(read_any("M79", MANAGE, DECIDE), scope="function")]
ConflictReader = Annotated[Authorized, Depends(read_any("M79", RESOLVE), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
NodeId = Annotated[str | None, Query(alias="nodeId")]


async def _of_node[Row: (EdgeHealth, EdgeEnrolment, EdgeConflict)](
    auth: Authorized, model: type[Row], node_id: str | None, status: tuple[Any, str | None]
) -> Select[Row]:
    query = select(model)
    if (wanted := await own_filter(auth, EdgeNode, node_id, "nodeId")) is not None:
        query = query.where(model.node_id == wanted)
    column, value = status
    return query if value is None else query.where(column == value)


@router.get("/edge-nodes")
async def nodes(auth: Reader, page: Paging, status: str | None = None) -> Page[NodeOut]:
    query = select(EdgeNode)
    if (wanted := filter_value(status, "status", get_args(NodeStatus))) is not None:
        query = query.where(EdgeNode.status == wanted)
    return await read_page(auth, query.order_by(EdgeNode.created_at, EdgeNode.id), NodeOut, page)


@router.get("/edge-node-health")
async def health(
    auth: HealthReader,
    page: Paging,
    node_id: NodeId = None,
    sync_state: Annotated[str | None, Query(alias="syncState")] = None,
) -> Page[HealthOut]:
    state = (EdgeHealth.sync_state, filter_value(sync_state, "syncState", get_args(SyncState)))
    query = await _of_node(auth, EdgeHealth, node_id, state)
    return await read_page(auth, query.order_by(EdgeHealth.node_id), HealthOut, page)


@router.get("/edge-enrolments")
async def enrolments(
    auth: JoinReader, page: Paging, node_id: NodeId = None, status: str | None = None
) -> Page[EnrolmentOut]:
    state = (EdgeEnrolment.status, filter_value(status, "status", get_args(EnrolmentStatus)))
    query = await _of_node(auth, EdgeEnrolment, node_id, state)
    order = (EdgeEnrolment.created_at.desc(), EdgeEnrolment.id)
    return await read_page(auth, query.order_by(*order), EnrolmentOut, page)


@router.get("/edge-sync-conflicts")
async def conflicts(
    auth: ConflictReader, page: Paging, node_id: NodeId = None, status: str | None = None
) -> Page[ConflictOut]:
    state = (EdgeConflict.status, filter_value(status, "status", get_args(ConflictStatus)))
    query = await _of_node(auth, EdgeConflict, node_id, state)
    order = (EdgeConflict.created_at.desc(), EdgeConflict.id)
    return await read_page(auth, query.order_by(*order), ConflictOut, page)
