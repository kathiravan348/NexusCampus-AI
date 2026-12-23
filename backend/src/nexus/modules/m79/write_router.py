"""M79 changes (D276, D300): adding and retiring servers, a second person letting them in, settling conflicts."""

import secrets
from datetime import datetime, timedelta
from hashlib import sha256
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select

from nexus.core.ids import new_id
from nexus.core.request_context import app_settings
from nexus.modules.m78.pages import now
from nexus.modules.m79.models import EdgeConflict, EdgeEnrolment, EdgeHealth, EdgeNode
from nexus.modules.m79.router import DECIDE, MANAGE, RESOLVE
from nexus.modules.m79.schemas import (
    ApproveIn,
    CodeOut,
    ConflictOut,
    DecisionIn,
    EnrolmentOut,
    NodeIn,
    NodeOut,
    RejectIn,
    ResolveIn,
    RetireIn,
)
from nexus.modules.online import Writer, conflict, online_writer, out, own_row, parse

router = APIRouter(prefix="/api/v1", tags=["m79"])
Manager = Annotated[Writer, Depends(online_writer("M79", MANAGE), scope="function")]
#: The answer holds a joining code, so it is never kept for a repeated request.
CodeMaker = Annotated[Writer, Depends(online_writer("M79", MANAGE, once=True), scope="function")]
Decider = Annotated[Writer, Depends(online_writer("M79", DECIDE), scope="function")]
Resolver = Annotated[Writer, Depends(online_writer("M79", RESOLVE), scope="function")]

DAY = timedelta(days=1)
#: 32 characters without 0, 1, I and O, so a code can be typed from a screen without mistakes.
LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"


def digest(secret: str) -> str:
    return sha256(secret.encode()).hexdigest()


async def _ask_to_join(writer: Writer, node: EdgeNode, at: datetime) -> CodeOut:
    """Makes a code for a server that has not joined; an earlier one that was not used ends."""
    db = writer.auth.ctx.db
    pending = select(EdgeEnrolment).where(EdgeEnrolment.node_id == node.id, EdgeEnrolment.status == "pending")
    for old in (await db.scalars(pending)).all():
        old.status = "expired"
    await db.flush()
    code = "-".join("".join(secrets.choice(LETTERS) for _ in range(4)) for _ in range(4))
    row = EdgeEnrolment(
        id=new_id("een"),
        tenant_id=node.tenant_id,
        node_id=node.id,
        requested_by_staff_profile_id=writer.staff_id,
        status="pending",
        code_hint=code[-4:],
        code_hash=digest(code),
        expires_at=at + DAY,
        created_at=at,
    )
    db.add(row)
    return CodeOut(node_id=node.id, code=code, expires_at=row.expires_at)


@router.post("/edge-nodes", status_code=201)
async def add(writer: CodeMaker, request: Request) -> CodeOut:
    body = parse(NodeIn, await request.body())
    at = now()
    node = EdgeNode(
        id=new_id("edg"),
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        name=body.name,
        site_label=body.site_label,
        status="enrolling",
        software_version=app_settings(request).app_version,
        served_modules=[],
        created_at=at,
    )
    writer.auth.ctx.db.add(node)
    await writer.auth.ctx.db.flush()
    made = await _ask_to_join(writer, node, at)
    await writer.audit("edgeNode", node.id, "name", "siteLabel", "enrolment")
    return made


@router.post("/edge-nodes/{row_id}/code", status_code=201)
async def new_code(writer: CodeMaker, row_id: str) -> CodeOut:
    node = await own_row(writer.auth, EdgeNode, row_id)
    if node.status != "enrolling":
        raise conflict()
    made = await _ask_to_join(writer, node, now())
    await writer.audit("edgeNode", node.id, "enrolment")
    return made


@router.patch("/edge-nodes/{row_id}")
async def rename(writer: Manager, request: Request, row_id: str) -> NodeOut:
    node = await own_row(writer.auth, EdgeNode, row_id)
    body = parse(NodeIn, await request.body())
    if node.status == "retired":
        raise conflict()
    node.name, node.site_label = body.name, body.site_label
    await writer.audit("edgeNode", node.id, "name", "siteLabel")
    return out(NodeOut, node)


@router.post("/edge-nodes/{row_id}/retire")
async def retire(writer: Manager, request: Request, row_id: str) -> NodeOut:
    """For good. Changes that still wait on the server are lost only when the person says so."""
    node = await own_row(writer.auth, EdgeNode, row_id)
    body = parse(RetireIn, await request.body())
    report = await writer.auth.ctx.db.get(EdgeHealth, node.id)
    waiting = report is not None and report.outbox_pending > 0
    if node.status in ("retired", "enrolling") or (waiting and not body.lose_waiting):
        raise conflict()
    node.status, node.retired_at = "retired", now()
    await writer.audit("edgeNode", node.id, "status", "retiredAt")
    return out(NodeOut, node)


@router.delete("/edge-nodes/{row_id}")
async def remove(writer: Manager, row_id: str) -> NodeOut:
    """Only a server that never joined; its joining requests go with it."""
    node = await own_row(writer.auth, EdgeNode, row_id)
    if node.status != "enrolling":
        raise conflict()
    answer = out(NodeOut, node)
    await writer.audit("edgeNode", node.id, "removed")
    await writer.auth.ctx.db.delete(node)
    return answer


@router.post("/edge-enrolments/{row_id}/decision")
async def decide(writer: Decider, request: Request, row_id: str) -> EnrolmentOut:
    """Two people: whoever asked for the code can never decide it."""
    row = await own_row(writer.auth, EdgeEnrolment, row_id)
    node = await own_row(writer.auth, EdgeNode, row.node_id)
    raw = await request.body()
    approve = parse(DecisionIn, raw).decision == "approve"
    reason = None
    if approve:
        parse(ApproveIn, raw)
    else:
        reason = parse(RejectIn, raw).reason
    at = now()
    if row.status != "pending" or row.expires_at <= at or node.status != "enrolling":
        raise conflict()
    if row.requested_by_staff_profile_id == writer.staff_id:
        raise conflict()
    row.status = "approved" if approve else "rejected"
    row.approved_by_staff_profile_id, row.decided_at, row.rejection_reason = writer.staff_id, at, reason
    if approve:  # not reachable until it reports
        node.status, node.enrolled_at = "offline", at
    fields = ("status", "approvedByStaffProfileId", "decidedAt", "rejectionReason")
    await writer.audit("edgeEnrolment", row.id, *fields)
    return out(EnrolmentOut, row)


@router.post("/edge-sync-conflicts/{row_id}/resolve")
async def resolve(writer: Resolver, request: Request, row_id: str) -> ConflictOut:
    """Once. A safety or append-only record is never replaced by what a campus server has."""
    row = await own_row(writer.auth, EdgeConflict, row_id)
    resolution = parse(ResolveIn, await request.body()).resolution
    kept = row.safety_record or row.merge_rule == "append-only"
    if row.status != "open" or (kept and resolution == "keep_client"):
        raise conflict()
    row.status, row.resolution, row.resolved_at = "resolved", resolution, now()
    await writer.audit("edgeSyncConflict", row.id, "status", "resolution", "resolvedAt")
    return out(ConflictOut, row)
