"""Webhook deliveries (M75, D292): one per event and address, retried, and given up after `max_attempts`.

An event becomes deliveries in the same transaction that publishes it. The worker then takes each one with a short
lease, sends it **outside** any transaction and writes down the result. A worker that dies in between leaves the lease
to end, so an event can arrive twice (same `Webhook-Id`) but is never lost.
"""

import asyncio
import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import httpx2
from sqlalchemy import delete, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.entitlements import module_enabled
from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.hashchain import format_instant
from nexus.core.ids import new_id
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.core.vault import HttpVault, Vault, key_name
from nexus.modules.m07.dispatch import Event
from nexus.modules.m75 import sender
from nexus.modules.m75.models import Delivery, Webhook
from nexus.modules.m75.service import SIGNING_SECRET
from nexus.settings import Settings

log = logging.getLogger("nexus.m75.webhooks")
Sessions = async_sessionmaker[AsyncSession]
PER_TURN = 20
TENANTS_AT_ONCE = 8
LEASE = timedelta(minutes=2)
KEEP = timedelta(days=30)
GONE = 410
#: An address that failed for this many events in a row is switched off until a person turns it on again.
GIVE_UP = 20
_EVENT = text("SELECT event_type, occurred_at, schema_version, payload FROM domain_events_outbox WHERE event_id = :id")


@dataclass(frozen=True)
class Taken:
    id: str
    subscription_id: str
    url: str
    try_number: int
    max_attempts: int
    headers: dict[str, str]
    body: bytes


def wait(try_number: int) -> timedelta:
    """1, 5, 25 minutes, then every two hours."""
    return min(timedelta(minutes=5 ** (try_number - 1)), timedelta(hours=2))


async def enqueue(session: AsyncSession, event: Event) -> int:
    """One waiting delivery for each address that listens to this event."""
    if not await module_enabled(session, event.tenant_id, "M75"):
        return 0
    stmt = select(Webhook.id).where(Webhook.status == "active", Webhook.event_types.contains([event.event_type]))
    ids = list(await session.scalars(stmt))
    now = datetime.now(UTC)
    for webhook_id in ids:
        row = insert(Delivery).values(
            id=new_id("whd"),
            tenant_id=event.tenant_id,
            subscription_id=webhook_id,
            event_id=event.event_id,
            event_type=event.event_type,
            attempt=1,
            status="pending",
            next_attempt_at=now,
            created_at=now,
        )
        await session.execute(row.on_conflict_do_nothing(constraint="uq_webhook_deliveries_once"))
    return len(ids)


async def _take(session: AsyncSession, ctx: TenantContext, vault: Vault, now: datetime) -> list[Taken]:
    """The oldest due deliveries, each held for a short time."""
    stmt = (
        select(Delivery, Webhook)
        .join(Webhook, Webhook.id == Delivery.subscription_id)
        .where(Delivery.next_attempt_at <= now, Webhook.status == "active")
        .order_by(Delivery.next_attempt_at, Delivery.id)
        .limit(PER_TURN)
        .with_for_update(of=Delivery, skip_locked=True)
    )
    taken = []
    for row, webhook in (await session.execute(stmt)).all():
        if (item := await _prepare(session, ctx, vault, row, webhook, now)) is not None:
            taken.append(item)
    return taken


async def _prepare(
    session: AsyncSession, ctx: TenantContext, vault: Vault, row: Delivery, webhook: Webhook, now: datetime
) -> Taken | None:
    event = (await session.execute(_EVENT, {"id": row.event_id})).one_or_none()
    if event is None:
        row.status, row.response_status, row.next_attempt_at = "abandoned", None, None
        return None
    row.next_attempt_at = now + LEASE
    body = sender.body_of(
        {
            "eventId": row.event_id,
            "eventType": event.event_type,
            "occurredAt": format_instant(event.occurred_at),
            "schemaVersion": event.schema_version,
            "tenantId": ctx.tenant_id,
            "payload": event.payload,
        }
    )
    cipher = FieldCipher(vault)
    secret = await cipher.decrypt(key_name(ctx.tenant_id, "tenant_data"), SIGNING_SECRET, webhook.signing_secret)
    return Taken(
        id=row.id,
        subscription_id=webhook.id,
        url=webhook.url,
        # A row that waits after an answer has made its attempt; one that got no answer already counts the next.
        try_number=row.attempt + 1 if row.status == "failed" else row.attempt,
        max_attempts=webhook.max_attempts,
        headers=sender.signed_headers(secret, row.event_id, body, now),
        body=body,
    )


async def _switch_off(session: AsyncSession, ctx: TenantContext, webhook_id: str, reason: str) -> None:
    stmt = update(Webhook).where(Webhook.id == webhook_id, Webhook.status == "active")
    changed = await session.execute(stmt.values(status="disabled", disabled_reason=reason).returning(Webhook.id))
    if changed.first() is None:
        return
    entry = AuditInput(
        action="m75.webhookSubscription.disabled",
        actor_kind="system",
        target_type="webhookSubscription",
        target_id=webhook_id,
        changes=changes("status", "disabledReason"),
    )
    await record_audit(session, ctx, entry)


async def _settle(session: AsyncSession, ctx: TenantContext, item: Taken, answer: sender.Answer, now: datetime) -> None:
    row = await session.scalar(select(Delivery).where(Delivery.id == item.id).with_for_update())
    if row is None or row.next_attempt_at is None:
        return  # the address was removed meanwhile
    row.attempt = item.try_number
    if answer.status is not None and 200 <= answer.status < 300:
        row.status, row.response_status, row.next_attempt_at, row.delivered_at = "delivered", answer.status, None, now
        return
    if answer.status == GONE or item.try_number >= item.max_attempts:
        row.status, row.response_status, row.next_attempt_at = "abandoned", None, None
        await session.flush()
        if answer.status == GONE:
            await _switch_off(session, ctx, item.subscription_id, "gone")
            return
        last = select(Delivery.status).where(
            Delivery.subscription_id == item.subscription_id, Delivery.next_attempt_at.is_(None)
        )
        states = list(await session.scalars(last.order_by(Delivery.created_at.desc(), Delivery.id).limit(GIVE_UP)))
        if len(states) == GIVE_UP and set(states) == {"abandoned"}:
            await _switch_off(session, ctx, item.subscription_id, "too_many_failures")
        return
    row.next_attempt_at = now + wait(item.try_number)
    row.response_status = answer.status
    if answer.status is None:
        row.status, row.attempt = "pending", item.try_number + 1
    else:
        row.status = "failed"


async def deliver_tenant(
    sessions: Sessions,
    settings: Settings,
    vault: Vault,
    http: httpx2.AsyncClient,
    ctx: TenantContext,
    now: datetime | None = None,
    find: sender.Resolver = sender.resolve,
) -> int:
    async with tenant_transaction(sessions, ctx, settings, write=True) as session:
        if not await module_enabled(session, ctx.tenant_id, "M75"):
            return 0
        items = await _take(session, ctx, vault, now or datetime.now(UTC))
    # Together, so one slow address does not hold up the others.
    answers = await asyncio.gather(*(sender.send(http, i.url, i.headers, i.body, find) for i in items))
    for item, answer in zip(items, answers, strict=True):
        async with tenant_transaction(sessions, ctx, settings, write=True) as session:
            await _settle(session, ctx, item, answer, now or datetime.now(UTC))
    async with tenant_transaction(sessions, ctx, settings, write=True) as session:
        old = (now or datetime.now(UTC)) - KEEP
        await session.execute(delete(Delivery).where(Delivery.next_attempt_at.is_(None), Delivery.created_at < old))
    return len(items)


async def deliver_all(sessions: Sessions, settings: Settings, now: datetime) -> int:
    async with sessions() as session:
        tenants = list((await session.execute(text("SELECT * FROM nexus_webhook_tenants()"))).scalars())
    if not tenants:
        return 0
    turn = asyncio.Semaphore(TENANTS_AT_ONCE)
    async with (
        # No proxy and no cookie: only the checked address is called.
        httpx2.AsyncClient(timeout=sender.TIMEOUT, trust_env=False) as http,
        httpx2.AsyncClient(timeout=10.0) as inside,
    ):
        vault = HttpVault(settings, inside)

        async def one(tenant_id: str) -> int:
            async with turn:
                try:
                    return await deliver_tenant(sessions, settings, vault, http, TenantContext(tenant_id))
                except ApiError:
                    log.info("webhooks skipped tenant")
                except Exception as exc:  # one tenant must not stop the others
                    log.warning("webhooks failed for tenant: %s", type(exc).__name__)
                return 0

        return sum(await asyncio.gather(*(one(tenant_id) for tenant_id in tenants)))
