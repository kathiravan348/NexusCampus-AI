"""Installed tenant adapters only. No provider credentials cross this interface."""

import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Literal, cast

from pydantic import Field
from sqlalchemy import func, select

from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m75 import connectors
from nexus.modules.m75.models import Connection, Mapping, SyncJob
from nexus.modules.m75.schemas import Entity, Kind
from nexus.modules.online import WriteInput, Writer, conflict, own_row

Category = Literal["school", "payments", "sms", "whatsapp", "email", "devices"]


@dataclass(frozen=True)
class Installation:
    kind: Kind
    category: Category
    # The adapter checks its own tenant-scoped credentials using only this synthetic input.
    probe: Callable[[str, dict[str, str]], Awaitable[bool]]


INSTALLED: dict[tuple[str, str], Installation] = {}


class Option(Contract):
    provider: str
    category: Category


class Preview(Contract):
    job_id: str
    entity: Entity
    fields: list[str]


class Status(Contract):
    options: list[Option]
    last_success: datetime | None
    silent: bool
    minutes: int | None
    test_id: str | None
    retry: Preview | None


class Monitor(WriteInput):
    minutes: int = Field(ge=1, le=525600)


class TestSettings(WriteInput):
    provider: str = Field(pattern=r"^[a-z][a-z0-9_-]{1,31}$")
    minutes: int = Field(ge=1, le=525600)


class Enable(WriteInput):
    test_id: str = Field(min_length=1, max_length=128)


class Retry(WriteInput):
    job_id: str = Field(min_length=1, max_length=128)
    fields: list[str] = Field(min_length=1, max_length=200)


def installed(row: Connection) -> dict[str, Installation]:
    return {
        key: adapter
        for (tenant, key), adapter in INSTALLED.items()
        if tenant == row.tenant_id and adapter.kind == row.kind and key in connectors.CONNECTORS
    }


async def preview(auth: Authorized, row: Connection) -> Preview | None:
    if row.status != "connected" or row.provider_key not in installed(row):
        return None
    db = auth.ctx.db
    # Never resend an export, partially applied import, payment or notification.
    job = await db.scalar(
        select(SyncJob)
        .where(SyncJob.connection_id == row.id)
        .order_by(SyncJob.created_at.desc(), SyncJob.id.desc())
        .limit(1)
    )
    if (
        not job
        or job.status != "failed"
        or job.direction != "import"
        or job.entity in ("message", "payment")
        or job.entity not in connectors.TARGETS
        or any(job.counts.values())
        or job.retry_of
        or (row.connected_at and job.created_at < row.connected_at)
    ):
        return None
    if await db.scalar(
        select(SyncJob.id).where(
            SyncJob.connection_id == row.id, (SyncJob.retry_of == job.id) | SyncJob.status.in_(("queued", "running"))
        )
    ):
        return None
    fields = list(
        await db.scalars(
            select(Mapping.nexus_field)
            .where(Mapping.connection_id == row.id, Mapping.entity == job.entity)
            .order_by(Mapping.position, Mapping.id)
        )
    )
    return Preview(job_id=job.id, entity=cast(Entity, job.entity), fields=fields) if fields else None


async def status(auth: Authorized, row: Connection) -> Status:
    now = datetime.now(UTC)
    latest = await auth.ctx.db.scalar(
        select(func.max(SyncJob.finished_at)).where(SyncJob.connection_id == row.id, SyncJob.status == "succeeded")
    )
    since = max(filter(None, [latest, row.connected_at]), default=None)
    silent = bool(
        row.silence_minutes
        and since
        and row.status in ("connected", "error")
        and now - since > timedelta(minutes=row.silence_minutes)
    )
    adapters = installed(row)
    fresh = row.tested_at and now - row.tested_at < timedelta(minutes=10) and row.provider_key in adapters
    return Status(
        options=[Option(provider=k, category=v.category) for k, v in sorted(adapters.items())],
        last_success=latest,
        silent=silent,
        minutes=row.silence_minutes,
        test_id=row.test_id if fresh else None,
        retry=await preview(auth, row),
    )


async def probe(writer: Writer, row_id: str, body: TestSettings) -> Status:
    row = await own_row(writer.auth, Connection, row_id)
    adapter = installed(row).get(body.provider)
    if not adapter or row.status != "draft":
        raise conflict()
    row.test_id, row.tested_at = None, None
    try:
        passed = await asyncio.wait_for(
            adapter.probe(row.tenant_id, {"reference": "sample", "result": "ok"}), timeout=5
        )
    except Exception:
        passed = False
    if passed is True:
        row.test_id, row.tested_at = new_id("test"), datetime.now(UTC)
        row.provider_key, row.silence_minutes = body.provider, body.minutes
    await writer.audit("integrationConnection", row.id, "testId", "testedAt", "providerKey", "silenceMinutes")
    return await status(writer.auth, row)


async def enable(writer: Writer, row_id: str, body: Enable) -> Status:
    row = await own_row(writer.auth, Connection, row_id)
    if row.status != "draft" or (await status(writer.auth, row)).test_id != body.test_id:
        raise conflict()
    row.status, row.connected_at = "connected", datetime.now(UTC)
    row.test_id = None
    await writer.audit("integrationConnection", row.id, "status", "connectedAt", "testId")
    return await status(writer.auth, row)


async def retry(writer: Writer, row_id: str, body: Retry) -> Status:
    row = await own_row(writer.auth, Connection, row_id)
    item = await preview(writer.auth, row)
    if not item or item.job_id != body.job_id or item.fields != body.fields:
        raise conflict()
    job = SyncJob(
        id=new_id("sync"),
        tenant_id=row.tenant_id,
        connection_id=row.id,
        entity=item.entity,
        direction="import",
        status="queued",
        created_at=datetime.now(UTC),
        retry_of=item.job_id,
        counts=dict.fromkeys(("read", "created", "updated", "skipped", "failed"), 0),
    )
    writer.auth.ctx.db.add(job)
    await writer.audit("integrationSyncJob", job.id, "retryOf", "status")
    return await status(writer.auth, row)
