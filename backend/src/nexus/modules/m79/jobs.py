"""M79 by the clock (D300): joining codes run out, and a server that stays silent counts as not reachable."""

import logging
from datetime import datetime, timedelta

from sqlalchemy import CursorResult, text, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from nexus.core.errors import ApiError
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.modules.m79.models import EdgeEnrolment, EdgeNode
from nexus.settings import Settings

log = logging.getLogger("nexus.m79")
#: A server reports every minute.
SILENT_AFTER = timedelta(minutes=5)


async def watch(session: AsyncSession, now: datetime) -> int:
    ended = (
        update(EdgeEnrolment)
        .where(EdgeEnrolment.status == "pending", EdgeEnrolment.expires_at <= now)
        .values(status="expired")
    )
    silent = (
        update(EdgeNode)
        .where(EdgeNode.status.in_(("active", "degraded")), EdgeNode.last_seen_at < now - SILENT_AFTER)
        .values(status="offline")
    )
    changed = 0
    for statement in (ended, silent):
        result = await session.execute(statement.execution_options(synchronize_session=False))
        changed += result.rowcount if isinstance(result, CursorResult) else 0
    return changed


async def watch_all(sessions: async_sessionmaker[AsyncSession], settings: Settings, now: datetime) -> int:
    async with sessions() as session, session.begin():
        tenants = list((await session.execute(text("SELECT * FROM nexus_audit_tenants()"))).scalars())
    changed = 0
    for tenant_id in tenants:
        ctx = TenantContext(tenant_id)
        try:
            async with tenant_transaction(sessions, ctx, settings, write=True) as session:
                changed += await watch(session, now)
        except ApiError:  # served from another region, or frozen
            log.debug("tenant skipped")
    return changed
