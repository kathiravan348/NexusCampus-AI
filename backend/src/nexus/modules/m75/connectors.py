"""Connector framework (M75, D292): how an outside service is read, whichever company makes it.

A **connector** knows one outside service and hands over its records page by page, with that service's own field
names. A **target** knows one kind of record in NexusCampus and its rules. The runner between them applies the fields a
person matched, counts, and stops when the service is disconnected. It keeps counts and a short code: never a record, a
name or a message of the other side. A module adds itself to `CONNECTORS` or `TARGETS`; none knows the other.
"""

import logging
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Literal, Protocol

from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from nexus.core.entitlements import module_enabled
from nexus.core.errors import ApiError
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.modules.m75 import models
from nexus.settings import Settings

log = logging.getLogger("nexus.m75.sync")
Sessions = async_sessionmaker[AsyncSession]
Record = Mapping[str, object]
Outcome = Literal["created", "updated", "skipped"]
LOST_AFTER = timedelta(hours=1)
JOBS_PER_TURN = 3


@dataclass(frozen=True)
class Source:
    """What a connector is told: where to read. Never what NexusCampus holds."""

    tenant_id: str
    connection_id: str
    external_tenant_id: str | None
    entity: str


class Connector(Protocol):
    def pages(self, source: Source) -> AsyncIterator[list[Record]]: ...


#: Writes one record under the tenant's own rules; raises `ValueError` when a value does not fit.
Target = Callable[[AsyncSession, TenantContext, Record], Awaitable[Outcome]]
CONNECTORS: dict[str, Connector] = {}
TARGETS: dict[str, Target] = {}


class Stopped(Exception):
    """The job was cancelled (service disconnected) while it ran."""


class Refused(Exception):
    """The job cannot run; `code` tells why."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def transform(kind: str, value: object) -> object:
    if value is None or kind == "none":
        return value
    clean = str(value).strip()
    if kind == "trim":
        return clean or None
    if kind == "lowercase":
        return clean.lower() or None
    if kind == "date":
        return date.fromisoformat(clean[:10]) if clean else None
    given, _, family = clean.partition(" ")  # split_name: the target decides which parts it keeps
    return {"given": given, "family": family.strip() or None}


def mapped(record: Record, fields: list[models.Mapping]) -> dict[str, object]:
    """Our field names and values of one record; a missing required value raises `ValueError`."""
    values: dict[str, object] = {}
    for field in fields:
        value = transform(field.transform, record.get(field.external_field))
        if value is None and field.required:
            raise ValueError("a required value is missing")
        values[field.nexus_field] = value
    return values


async def _claim(session: AsyncSession, now: datetime) -> models.SyncJob | None:
    Job = models.SyncJob
    lost = update(Job).where(Job.status == "running", Job.started_at < now - LOST_AFTER)
    await session.execute(lost.values(status="failed", error_code="interrupted", finished_at=now))
    stmt = select(Job).where(Job.status == "queued").order_by(Job.created_at, Job.id).limit(1)
    job = await session.scalar(stmt.with_for_update(skip_locked=True))
    if job is not None:
        job.status, job.started_at = "running", now
    return job


async def _prepare(
    session: AsyncSession, job: models.SyncJob
) -> tuple[Connector, Target, Source, list[models.Mapping]]:
    service = await session.get_one(models.Connection, job.connection_id)
    connector, target = CONNECTORS.get(service.provider_key), TARGETS.get(job.entity)
    if service.status != "connected":
        raise Refused("not_connected")
    if connector is None or target is None or job.direction != "import":
        raise Refused("not_supported")
    stmt = select(models.Mapping).where(
        models.Mapping.connection_id == job.connection_id, models.Mapping.entity == job.entity
    )
    fields = list(await session.scalars(stmt.order_by(models.Mapping.position, models.Mapping.id)))
    if not fields:
        raise Refused("mapping_invalid")
    source = Source(job.tenant_id, service.id, service.external_tenant_id, job.entity)
    return connector, target, source, fields


async def _page(
    session: AsyncSession,
    ctx: TenantContext,
    job_id: str,
    records: list[Record],
    target: Target,
    fields: list[models.Mapping],
) -> None:
    """One page in one transaction, with its counts. A record that does not fit is counted and left out."""
    job = await session.scalar(select(models.SyncJob).where(models.SyncJob.id == job_id).with_for_update())
    if job is None or job.status != "running":
        raise Stopped
    counts = dict(job.counts)
    for record in records:
        counts["read"] += 1
        try:
            async with session.begin_nested():
                counts[await target(session, ctx, mapped(record, fields))] += 1
        except ValueError:
            counts["failed"] += 1
    job.counts = counts


async def run_job(sessions: Sessions, settings: Settings, ctx: TenantContext, now: datetime) -> bool:
    """Runs the oldest waiting job; False when there is none."""
    async with tenant_transaction(sessions, ctx, settings, write=True) as session:
        if not await module_enabled(session, ctx.tenant_id, "M75"):
            return False
        job = await _claim(session, now)
        if job is None:
            return False
        job_id = job.id
    code: str | None = None
    try:
        async with tenant_transaction(sessions, ctx, settings) as session:
            connector, target, source, fields = await _prepare(session, await session.get_one(models.SyncJob, job_id))
            session.expunge_all()
        async for records in connector.pages(source):
            async with tenant_transaction(sessions, ctx, settings, write=True) as session:
                await _page(session, ctx, job_id, records, target, fields)
    except Stopped:
        return True
    except Refused as exc:
        code = exc.code
    except Exception as exc:  # the message can hold a value of a record
        log.warning("sync job failed: %s", type(exc).__name__)
        code = "source_failed"
    async with tenant_transaction(sessions, ctx, settings, write=True) as session:
        done = update(models.SyncJob).where(models.SyncJob.id == job_id, models.SyncJob.status == "running")
        status = "failed" if code else "succeeded"
        await session.execute(done.values(status=status, error_code=code, finished_at=datetime.now(UTC)))
    return True


async def sync_all(sessions: Sessions, settings: Settings, now: datetime) -> int:
    async with sessions() as session:
        tenants = list((await session.execute(text("SELECT * FROM nexus_sync_tenants()"))).scalars())
    total = 0
    for tenant_id in tenants:
        try:
            for _ in range(JOBS_PER_TURN):
                if not await run_job(sessions, settings, TenantContext(tenant_id), datetime.now(UTC)):
                    break
                total += 1
        except ApiError:
            log.info("sync skipped tenant")
        except Exception as exc:
            log.warning("sync failed for tenant: %s", type(exc).__name__)
    return total
