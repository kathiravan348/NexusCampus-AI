"""M75 changes of API clients and webhooks (NEX-766, D270). A secret is in one answer only and in no log or store."""

from datetime import UTC, datetime
from hashlib import sha256
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, Request
from sqlalchemy import delete

from nexus.core.ids import new_id
from nexus.modules.m75 import service
from nexus.modules.m75.models import ApiClient, Delivery, Webhook
from nexus.modules.m75.schemas import (
    ApiClientIn,
    ApiClientOut,
    ApiClientSecretOut,
    ApiClientStatusIn,
    WebhookIn,
    WebhookOut,
    WebhookSecretOut,
    WebhookStatusIn,
)
from nexus.modules.online import Writer, conflict, invalid_field, online_writer, out, own_row, parse

router = APIRouter(prefix="/api/v1", tags=["m75"])
Clients = Annotated[Writer, Depends(online_writer("M75", service.CLIENTS), scope="function")]
ClientsOnce = Annotated[Writer, Depends(online_writer("M75", service.CLIENTS, once=True), scope="function")]
Hooks = Annotated[Writer, Depends(online_writer("M75", service.WEBHOOKS), scope="function")]
HooksOnce = Annotated[Writer, Depends(online_writer("M75", service.WEBHOOKS, once=True), scope="function")]


def _now() -> datetime:
    return datetime.now(UTC).replace(microsecond=0)


def _hash(secret: str) -> str:
    return sha256(secret.encode()).hexdigest()


@router.post("/api-clients", status_code=201)
async def add_client(writer: ClientsOnce, request: Request) -> ApiClientSecretOut:
    body = parse(ApiClientIn, await request.body())
    allowed = {item.code: item.places for item in await service.grantable(writer.auth)}
    if not set(body.scopes) <= allowed.keys():
        raise invalid_field("scopes")
    secret, now = service.new_secret(), _now()
    row = ApiClient(
        id=new_id("apc"),
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        name=body.name,
        client_id=f"nxc_{uuid4().hex}",
        scopes=body.scopes,
        grants=[
            {"code": code, "kind": place.kind, "targetId": place.target_id}
            for code in body.scopes
            for place in allowed[code]
        ],
        status="active",
        rate_limit_per_minute=body.rate_limit_per_minute,
        secret_hash=_hash(secret),
        secret_last4=secret[-4:],
        secret_rotated_at=now,
        created_by_staff_profile_id=writer.staff_id,
        created_at=now,
    )
    writer.auth.ctx.db.add(row)
    await writer.audit("apiClient", row.id, "name", "scopes", "rateLimitPerMinute", "status")
    return ApiClientSecretOut(client_id=row.client_id, secret=secret, issued_at=now)


@router.post("/api-clients/{row_id}/secret")
async def rotate_client(writer: ClientsOnce, row_id: str) -> ApiClientSecretOut:
    """The old secret stops working at once."""
    row = await own_row(writer.auth, ApiClient, row_id)
    if row.status == "revoked":
        raise conflict()
    secret, now = service.new_secret(), _now()
    row.secret_hash, row.secret_last4, row.secret_rotated_at = _hash(secret), secret[-4:], now
    await writer.audit("apiClient", row.id, "secretRotatedAt")
    return ApiClientSecretOut(client_id=row.client_id, secret=secret, issued_at=now)


@router.post("/api-clients/{row_id}/status")
async def client_status(writer: Clients, request: Request, row_id: str) -> ApiClientOut:
    row = await own_row(writer.auth, ApiClient, row_id)
    body = parse(ApiClientStatusIn, await request.body())
    if row.status in ("revoked", body.status):
        raise conflict()
    row.status = body.status
    row.revoked_at = _now() if body.status == "revoked" else None
    await writer.audit("apiClient", row.id, "status", "revokedAt")
    return out(ApiClientOut, row)


@router.post("/webhook-subscriptions", status_code=201)
async def add_webhook(writer: HooksOnce, request: Request) -> WebhookSecretOut:
    body = parse(WebhookIn, await request.body())
    secret, now = service.new_secret(), _now()
    row = Webhook(
        id=new_id("whs"),
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        url=body.url,
        event_types=list(body.event_types),
        status="active",
        signing_secret=await service.seal(writer.auth, request, secret),
        signing_secret_last4=secret[-4:],
        signing_algorithm="hmac-sha256",
        max_attempts=5,
        created_at=now,
    )
    writer.auth.ctx.db.add(row)
    await writer.audit("webhookSubscription", row.id, "url", "eventTypes", "status")
    return WebhookSecretOut(id=row.id, secret=secret, issued_at=now)


@router.post("/webhook-subscriptions/{row_id}/secret")
async def rotate_webhook(writer: HooksOnce, request: Request, row_id: str) -> WebhookSecretOut:
    row = await own_row(writer.auth, Webhook, row_id)
    secret, now = service.new_secret(), _now()
    row.signing_secret = await service.seal(writer.auth, request, secret)
    row.signing_secret_last4 = secret[-4:]
    await writer.audit("webhookSubscription", row.id, "signingSecret")
    return WebhookSecretOut(id=row.id, secret=secret, issued_at=now)


@router.post("/webhook-subscriptions/{row_id}/status")
async def webhook_status(writer: Hooks, request: Request, row_id: str) -> WebhookOut:
    row = await own_row(writer.auth, Webhook, row_id)
    body = parse(WebhookStatusIn, await request.body())
    if row.status == body.status:
        raise conflict()
    row.status, row.disabled_reason = body.status, None
    await writer.audit("webhookSubscription", row.id, "status", "disabledReason")
    return out(WebhookOut, row)


@router.delete("/webhook-subscriptions/{row_id}")
async def remove_webhook(writer: Hooks, row_id: str) -> WebhookOut:
    row = await own_row(writer.auth, Webhook, row_id)
    answer = out(WebhookOut, row)
    db = writer.auth.ctx.db
    await db.execute(delete(Delivery).where(Delivery.subscription_id == row_id))
    await db.delete(row)
    await writer.audit("webhookSubscription", row_id, "deleted")
    return answer
