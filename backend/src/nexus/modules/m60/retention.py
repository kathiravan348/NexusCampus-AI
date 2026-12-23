"""Old visitor passes go away with their photos (D305). The time comes from the privacy rules the institution follows;
without any rule nothing is deleted by itself. The gate log stays: afterwards it says that a visitor came, not who.
"""

import logging
from datetime import datetime, timedelta

from sqlalchemy import ColumnElement, delete, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.concurrency import run_in_threadpool

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError
from nexus.core.storage import ObjectStore
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.modules.m06.models import TenantCompliance
from nexus.modules.m06.packs import packs_for
from nexus.modules.m60.models import VisitorPass, VisitorPhoto
from nexus.modules.m60.photos import object_store
from nexus.settings import Settings

log = logging.getLogger("nexus.m60.retention")
ACTION = "m60.visitorPass.expired"
AT_ONCE = 200


def _over(limit: datetime) -> ColumnElement[bool]:
    """The visit ended before `limit`. Who is still on site according to the pass stays, however old it is."""
    end = func.greatest(VisitorPass.expected_to, VisitorPass.checked_out_at)
    young = select(VisitorPhoto.id).where(VisitorPhoto.pass_id == VisitorPass.id, VisitorPhoto.created_at >= limit)
    return (VisitorPass.status != "checked_in") & (end < limit) & ~young.exists()


async def sweep(session: AsyncSession, ctx: TenantContext, store: ObjectStore, now: datetime) -> int:
    codes = set(await session.scalars(select(TenantCompliance.pack_code)))
    days = min((pack.retention_days_default for pack in packs_for(codes)), default=None)
    if days is None:
        return 0
    old = select(VisitorPass.id).where(_over(now - timedelta(days=days)))
    old = old.order_by(VisitorPass.expected_to, VisitorPass.id).limit(AT_ONCE).with_for_update(skip_locked=True)
    passes = list(await session.scalars(old))
    if not passes:
        return 0
    photos = list(await session.scalars(select(VisitorPhoto).where(VisitorPhoto.pass_id.in_(passes))))
    # The pictures first: if this stops half-way, the rows still say what is left to delete.
    for photo in photos:
        for key in (photo.object_key, f"t/{photo.tenant_id}/m60/{photo.id}"):  # checked, and as uploaded
            await run_in_threadpool(store.delete, photo.tenant_id, key)
    await session.execute(delete(VisitorPhoto).where(VisitorPhoto.pass_id.in_(passes)))
    await session.execute(delete(VisitorPass).where(VisitorPass.id.in_(passes)))
    for pass_id in passes:
        event = AuditInput(
            action=ACTION, actor_kind="system", target_type="visitorPass", target_id=pass_id, changes=changes("removed")
        )
        await record_audit(session, ctx, event)
    return len(passes)


async def sweep_all(sessions: async_sessionmaker[AsyncSession], settings: Settings, now: datetime) -> int:
    async with sessions() as session, session.begin():
        tenants = list((await session.execute(text("SELECT * FROM nexus_audit_tenants()"))).scalars())
    store = await run_in_threadpool(object_store, settings)
    total = 0
    for tenant_id in tenants:
        ctx = TenantContext(tenant_id)
        try:
            async with tenant_transaction(sessions, ctx, settings, write=True) as session:
                total += await sweep(session, ctx, store, now)
        except ApiError:  # served from another region, frozen, or the store is away: at the next turn
            log.info("visitor pass clean-up skipped a tenant")
    return total
