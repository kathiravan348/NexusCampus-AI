"""M75 changes of services, and decisions on suggested matches (NEX-781, D271)."""

from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy import delete, or_, select, update

from nexus.core.ids import new_id
from nexus.modules.m75 import service, setup
from nexus.modules.m75.lti_models import LtiLineItem, LtiScore, LtiTool
from nexus.modules.m75.models import Connection, Mapping, Suggestion, SyncJob
from nexus.modules.m75.schemas import ConnectionIn, ConnectionOut, MappingDecisionIn, SuggestionOut
from nexus.modules.online import Writer, conflict, online_writer, out, own_row, parse

router = APIRouter(prefix="/api/v1", tags=["m75"])
Manage = Annotated[Writer, Depends(online_writer("M75", service.MANAGE), scope="function")]


def _now() -> datetime:
    return datetime.now(UTC).replace(microsecond=0)


@router.post("/integration-connections", status_code=201)
async def add_connection(writer: Manage, request: Request) -> ConnectionOut:
    """An unfinished service; signing in to it belongs to its connector."""
    body = parse(ConnectionIn, await request.body())
    row = Connection(
        id=new_id("con"),
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        kind=body.kind,
        provider_key="unassigned",
        name=body.name,
        status="draft",
        created_at=_now(),
    )
    writer.auth.ctx.db.add(row)
    await writer.audit("integrationConnection", row.id, "kind", "name", "status")
    return out(ConnectionOut, row)


@router.post("/integration-connections/{row_id}/disconnect")
async def disconnect(writer: Manage, row_id: str) -> ConnectionOut:
    """Stops waiting and running syncs at once; what was brought in stays."""
    row = await own_row(writer.auth, Connection, row_id)
    if row.status not in ("connected", "error"):
        raise conflict()
    row.test_id, row.tested_at = None, None
    row.status, row.last_error_code, row.connected_at = "disconnected", None, None
    db = writer.auth.ctx.db
    mine = SyncJob.connection_id == row_id
    await db.execute(delete(SyncJob).where(mine, SyncJob.status == "queued"))
    await db.execute(
        update(SyncJob).where(mine, SyncJob.status == "running").values(status="cancelled", finished_at=_now())
    )
    await writer.audit("integrationConnection", row.id, "status", "lastErrorCode", "connectedAt")
    return out(ConnectionOut, row)


@router.delete("/integration-connections/{row_id}")
async def remove_connection(writer: Manage, row_id: str) -> ConnectionOut:
    row = await own_row(writer.auth, Connection, row_id)
    if row.status not in ("draft", "disconnected"):
        raise conflict()
    answer = out(ConnectionOut, row)
    db = writer.auth.ctx.db
    tool = select(LtiTool.id).where(LtiTool.connection_id == row_id)
    items = select(LtiLineItem.assessment_id).where(LtiLineItem.tool_id.in_(tool))
    await db.execute(delete(LtiScore).where(LtiScore.assessment_id.in_(items)))  # marks themselves stay
    await db.execute(delete(LtiLineItem).where(LtiLineItem.tool_id.in_(tool)))
    await db.execute(delete(LtiTool).where(LtiTool.connection_id == row_id))
    for model in (SyncJob, Mapping, Suggestion):
        await db.execute(delete(model).where(model.connection_id == row_id))
    await db.delete(row)
    await writer.audit("integrationConnection", row_id, "deleted")
    return answer


async def _taken(writer: Writer, row: Suggestion) -> bool:
    """Either field is already matched, or accepted for another field, in the same service."""

    def same(model: Any) -> Any:
        return select(model.id).where(
            model.connection_id == row.connection_id,
            model.entity == row.entity,
            or_(model.external_field == row.external_field, model.nexus_field == row.nexus_field),
        )

    db = writer.auth.ctx.db
    matched = await db.scalar(same(Mapping).limit(1))
    accepted = await db.scalar(same(Suggestion).where(Suggestion.decision == "accepted").limit(1))
    return matched is not None or accepted is not None


@router.post("/integration-mapping-suggestions/{row_id}/decision")
async def decide(writer: Manage, request: Request, row_id: str) -> SuggestionOut:
    """Records the choice of a person; no matched field changes by it (D271)."""
    row = await own_row(writer.auth, Suggestion, row_id)
    body = parse(MappingDecisionIn, await request.body())
    if row.decision != "pending" or (body.decision == "accepted" and await _taken(writer, row)):
        raise conflict()
    row.decision, row.decided_by_staff_profile_id, row.decided_at = body.decision, writer.staff_id, _now()
    await writer.audit("mappingSuggestion", row.id, "decision", "decidedByStaffProfileId", "decidedAt")
    return out(SuggestionOut, row)


@router.post("/integration-connections/{row_id}/probe")
async def connector_probe(writer: Manage, request: Request, row_id: str) -> setup.Status:
    return await setup.probe(writer, row_id, parse(setup.TestSettings, await request.body()))


@router.post("/integration-connections/{row_id}/enable")
async def connector_enable(writer: Manage, request: Request, row_id: str) -> setup.Status:
    return await setup.enable(writer, row_id, parse(setup.Enable, await request.body()))


@router.post("/integration-connections/{row_id}/retry")
async def connector_retry(writer: Manage, request: Request, row_id: str) -> setup.Status:
    return await setup.retry(writer, row_id, parse(setup.Retry, await request.body()))


@router.post("/integration-connections/{row_id}/monitor")
async def connector_monitor(writer: Manage, request: Request, row_id: str) -> setup.Status:
    row = await own_row(writer.auth, Connection, row_id)
    if row.status not in ("connected", "error"):
        raise conflict()
    row.silence_minutes = parse(setup.Monitor, await request.body()).minutes
    await writer.audit("integrationConnection", row.id, "silenceMinutes")
    return await setup.status(writer.auth, row)
