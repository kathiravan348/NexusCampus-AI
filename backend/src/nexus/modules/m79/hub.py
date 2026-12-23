"""The main server's side of a campus server (D301). Every route needs the server's own secret, not a person's session.

A server shows its joining code once with a secret it made itself. After a second person has said yes (D276), that
secret opens the routes below. Changes run through the normal routes in the person's own name: same rights, same checks,
same audit. A server can only act for people who signed in through it in the last seven days.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from hashlib import sha256
from json import dumps
from typing import Any, Literal

import httpx2
from fastapi import APIRouter, Request
from sqlalchemy import and_, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core import db
from nexus.core.entitlements import ensure_module_enabled
from nexus.core.errors import ApiError
from nexus.core.request_context import app_settings, session_context
from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER, SESSION_COOKIE, token_hash
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.core.vault import key_name
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m10.service import audit
from nexus.modules.m78.pages import now
from nexus.modules.m79.hub_schemas import (
    ForwardIn,
    ForwardOut,
    ItemIn,
    ItemOut,
    JoinIn,
    PassOut,
    ReaderOut,
    ReportIn,
    State,
    StateOut,
)
from nexus.modules.m79.models import EdgeConflict, EdgeHealth, EdgeNode
from nexus.modules.m79.passes import EdgePass, make_pass, open_pass, rest, wake
from nexus.modules.m79.travel import API, Change, change_of, read_of
from nexus.modules.m80.models import IotDevice, IotIdentity
from nexus.modules.m83.keys import cipher_of
from nexus.modules.online import parse

router = APIRouter(prefix="/api/v1/edge-hub", tags=["m79"], include_in_schema=False)
#: Answers that say "not now" instead of "no".
LATER = frozenset({401, 408, 423, 429})
FIELD = "m79.syncConflict.heldWrite"


@dataclass(frozen=True)
class Hub:
    tenant: TenantContext
    node_id: str
    state: State


def _no_entry() -> ApiError:
    return ApiError(401, "unauthorized", "This campus server is not known here.")


async def _who(request: Request) -> Hub:
    kind, _, secret = request.headers.get("Authorization", "").partition(" ")
    if kind != "Edge" or not 32 <= len(secret) <= 200:
        raise _no_entry()
    async with db.sessionmaker()() as session, session.begin():
        stmt = text("SELECT tenant_id, node_id, enrolment, node FROM nexus_edge_who(:hash)")
        row = (await session.execute(stmt, {"hash": token_hash(secret)})).one_or_none()
    if row is None:
        raise _no_entry()
    states: dict[str, State] = {"pending": "pending", "approved": "joined"}
    state = "retired" if row.node == "retired" else states.get(row.enrolment, "refused")
    return Hub(TenantContext(row.tenant_id), row.node_id, state)


@asynccontextmanager
async def _open(request: Request, hub: Hub, *, write: bool = True) -> AsyncIterator[tuple[AsyncSession, EdgeNode]]:
    async with tenant_transaction(db.sessionmaker(), hub.tenant, app_settings(request), write=write) as session:
        await ensure_module_enabled(session, hub.tenant.tenant_id, "M79")
        node = await session.scalar(select(EdgeNode).where(EdgeNode.id == hub.node_id))
        if node is None:
            raise _no_entry()
        yield session, node


async def _joined(request: Request) -> Hub:
    hub = await _who(request)
    if hub.state != "joined":
        raise ApiError(403, "forbidden", "This campus server has not been let in.")
    return hub


@router.post("/join", status_code=201)
async def join(request: Request) -> StateOut:
    """Shows a code once. It binds the secret to the request; the secret opens nothing until someone says yes."""
    body = parse(JoinIn, await request.body())
    async with db.sessionmaker()() as session, session.begin():
        stmt = text("SELECT nexus_edge_claim(:code, :secret, :now)")
        values = {"code": sha256(body.code.encode()).hexdigest(), "secret": token_hash(body.secret), "now": now()}
        if await session.scalar(stmt, values) is None:
            raise _no_entry()
    return StateOut(state="pending", name="")


@router.get("/state")
async def state(request: Request) -> StateOut:
    hub = await _who(request)
    async with _open(request, hub, write=False) as (_, node):
        return StateOut(state=hub.state, name=node.name)


@router.post("/report")
async def report(request: Request) -> StateOut:
    """Figures about the server itself, never about a person. The time is the main server's own."""
    hub = await _joined(request)
    body = parse(ReportIn, await request.body())
    at = now()
    values = body.model_dump(exclude={"software_version", "served_modules"})
    async with _open(request, hub) as (session, node):
        row = insert(EdgeHealth).values(node_id=node.id, tenant_id=node.tenant_id, reported_at=at, **values)
        await session.execute(row.on_conflict_do_update(index_elements=["node_id"], set_={"reported_at": at, **values}))
        troubled = bool(body.issue_keys) or body.sync_state == "failing"
        node.status, node.last_seen_at = "degraded" if troubled else "active", at
        node.software_version = body.software_version
        node.served_modules = [
            {**served.model_dump(mode="json", by_alias=True), "offlineLevel": "L3"} for served in body.served_modules
        ]
        return StateOut(state="joined", name=node.name)


@router.get("/readers")
async def readers(request: Request) -> list[ReaderOut]:
    """Whose messages this server may hold while the internet is away (D303)."""
    hub = await _joined(request)
    async with _open(request, hub, write=False) as (session, node):
        of_device = and_(IotDevice.id == IotIdentity.device_id, IotDevice.edge_node_id == node.id)
        live = (IotIdentity.revoked_at.is_(None), IotIdentity.expires_at > now(), IotDevice.status != "retired")
        rows = await session.scalars(select(IotIdentity).join(IotDevice, of_device).where(*live))
        return [ReaderOut(fingerprint=row.certificate_fingerprint, certificate=row.certificate) for row in rows]


@router.post("/passes", status_code=201)
async def new_pass(request: Request) -> PassOut:
    """The person's own session comes along: only someone who signed in through the server gets a pass."""
    hub = await _joined(request)
    async with session_context(request) as ctx:
        if ctx.tenant.tenant_id != hub.tenant.tenant_id:
            raise ApiError(403, "forbidden", "This campus server belongs to another institution.")
        await ensure_module_enabled(ctx.db, ctx.tenant.tenant_id, "M79")
        node = await ctx.db.scalar(select(EdgeNode).where(EdgeNode.id == hub.node_id))
        if node is None:
            raise _no_entry()
        made, secret = await make_pass(ctx, app_settings(request), node, now())
        staff = select(RoleProfile.id).where(
            RoleProfile.person_id == ctx.person_id, RoleProfile.kind == "staff", RoleProfile.status == "active"
        )
        await audit(ctx.db, ctx.tenant, ctx.user_id, "m79.pass.made", ("edgeNode", node.id), ["pass"])
        return PassOut(
            secret=secret,
            expires_at=made.expires_at,
            tenant_id=ctx.tenant.tenant_id,
            user_id=ctx.user_id,
            staff_profile_id=await ctx.db.scalar(staff.order_by(RoleProfile.id).limit(1)),
        )


def _allowed(item: ItemIn) -> Change | None:
    """The change, or None for a read; anything not on the list is an error of the server, not of the person."""
    path = item.path.partition("?")[0]
    if item.method == "GET":
        if read_of(path) is None:
            raise ApiError(422, "invalid_request", "This does not travel through a campus server.")
        return None
    change = change_of("POST", item.path)
    if change is None or not item.key or item.captured_at is None or not isinstance(item.body, dict):
        raise ApiError(422, "invalid_request", "This does not travel through a campus server.")
    return change


async def _apply(request: Request, cookie: str, item: ItemIn) -> tuple[int, Any]:
    """Runs the item through the normal route as the person of the pass."""
    headers = {"Cookie": f"{SESSION_COOKIE}={cookie}; {CSRF_COOKIE}=edge", CSRF_HEADER: "edge"}
    if item.key:
        headers["Idempotency-Key"] = item.key
    if item.device_id:
        headers["X-Device-Id"] = item.device_id
    transport = httpx2.ASGITransport(app=request.app, raise_app_exceptions=False)
    async with httpx2.AsyncClient(transport=transport, base_url="http://edge-hub") as http:
        json = item.body if item.method == "POST" else None
        answer = await http.request(item.method, API + item.path, headers=headers, json=json)
    try:
        return answer.status_code, answer.json()
    except ValueError:
        return answer.status_code, None


async def _refused(request: Request, hub: Hub, row: EdgePass, item: ItemIn, change: Change) -> None:
    """Keeps a change the central record did not take, sealed, for a person to settle. Sent twice, it is kept once."""
    held = dumps({"userId": row.user_id, "path": item.path, "body": item.body}, ensure_ascii=False)
    sealed = await cipher_of(request).encrypt(key_name(row.tenant_id, "tenant_data"), FIELD, held)
    at = now()
    async with _open(request, hub) as (session, node):
        made = await session.execute(
            insert(EdgeConflict)
            .values(
                id=f"esc-{sha256(f'{node.id}|{row.user_id}|{item.key}'.encode()).hexdigest()[:32]}",
                tenant_id=node.tenant_id,
                node_id=node.id,
                device_id=item.device_id or node.id,
                module_id=change.module,
                operation=change.operation,
                merge_rule=change.merge_rule,
                summary_key=change.summary_key,
                client_version=0,
                server_version=0,
                safety_record=change.safety,
                status="open",
                created_at=at,
                captured_at=item.captured_at,
                held_write=sealed,
            )
            .on_conflict_do_nothing(index_elements=["id"])
            .returning(EdgeConflict.id)
        )
        if (new := made.scalar_one_or_none()) is not None:
            target = ("edgeSyncConflict", new)
            await audit(session, hub.tenant, row.user_id, "m79.sync.refused", target, ["status", "heldWrite"])


@router.post("/forward")
async def forward(request: Request) -> ForwardOut:
    hub = await _joined(request)
    body = parse(ForwardIn, await request.body())
    changes = [_allowed(item) for item in body.items]
    async with _open(request, hub) as (session, node):
        found = await open_pass(session, node.id, body.secret)
        if found is None:
            return ForwardOut(alive=False, items=[])
        cookie = await wake(session, found.row, now()) if found.usable else ""
    results: list[ItemOut] = []
    try:
        for item, change in zip(body.items, changes, strict=True):
            in_time = found.usable and (item.captured_at or now()) < found.ends_at
            status, answer = await _apply(request, cookie, item) if in_time else (403, None)
            outcome: Literal["done", "refused", "later"] = "done"
            if status >= 500 or status in LATER:
                outcome = "later"
            elif status >= 400:
                outcome = "refused"
                if change is not None:
                    await _refused(request, hub, found.row, item, change)
            results.append(ItemOut(outcome=outcome, status=status, body=answer if change is None else None))
    finally:
        async with _open(request, hub) as (session, _):
            await rest(session, found.row)
    return ForwardOut(alive=found.usable and now() < found.ends_at, items=results)
