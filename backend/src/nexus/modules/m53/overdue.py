"""Tenant-scoped overdue out-pass sweep and M07 notifications."""

import logging
from datetime import datetime

from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError
from nexus.core.events import emit_event
from nexus.core.ids import new_id
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m07.models import NotificationTemplate
from nexus.modules.m13.models import Learner
from nexus.modules.m14.models import GuardianRelationship
from nexus.modules.m53.models import BedAllocation, HostelBlockWarden, HostelRoom, OutPass
from nexus.settings import Settings

log = logging.getLogger("nexus.m53.overdue")
EVENT = "m53.outPass.overdue"
CHANNELS = ["push", "email"]
MESSAGES = {
    "en": ("Out-pass overdue", "An out-pass is overdue. Open NexusCampus for details."),
    "hi": ("आउट-पास में देरी", "एक आउट-पास की वापसी का समय निकल गया है। विवरण के लिए NexusCampus खोलें।"),
    "ta": ("வெளிச்செல்லும் அனுமதி தாமதம்", "ஒரு வெளிச்செல்லும் அனுமதி தாமதமாகியுள்ளது. விவரங்களுக்கு NexusCampus-ஐத் திறக்கவும்."),
}


async def sweep(session: AsyncSession, ctx: TenantContext, now: datetime) -> int:
    stmt = select(OutPass).where(OutPass.status == "out", OutPass.return_by < now)
    stmt = stmt.order_by(OutPass.return_by, OutPass.id).limit(200).with_for_update(skip_locked=True)
    rows = list(await session.scalars(stmt))
    if not rows:
        return 0
    for channel in CHANNELS:
        for locale, (subject, body) in MESSAGES.items():
            template = insert(NotificationTemplate).values(
                id=new_id("ntp"),
                tenant_id=ctx.tenant_id,
                event_type=EVENT,
                channel=channel,
                locale=locale,
                subject=subject if channel == "email" else None,
                body=body,
                version=1,
                enabled=True,
                updated_at=now,
            )
            await session.execute(template.on_conflict_do_nothing(constraint="one_per_event_channel_locale"))
    for row in rows:
        wardens = (
            select(RoleProfile.person_id)
            .join(HostelBlockWarden, HostelBlockWarden.staff_profile_id == RoleProfile.id)
            .join(HostelRoom, HostelRoom.block_id == HostelBlockWarden.block_id)
            .join(BedAllocation, BedAllocation.room_id == HostelRoom.id)
            .where(BedAllocation.learner_id == row.learner_id, BedAllocation.status == "active")
        )
        guardians = (
            select(GuardianRelationship.guardian_person_id)
            .join(Learner, Learner.person_id == GuardianRelationship.learner_person_id)
            .where(Learner.id == row.learner_id)
        )
        recipients = sorted(await session.scalars(wardens.union(guardians)))
        row.status = "overdue"
        row.updated_at = now
        await session.flush()
        audit = AuditInput(
            action=EVENT,
            actor_kind="system",
            target_type="outPass",
            target_id=row.id,
            changes=changes("status", "updatedAt"),
        )
        await record_audit(session, ctx, audit)
        payload = {"recipientPersonIds": recipients, "values": {}, "urgent": True, "channels": CHANNELS}
        await emit_event(
            session, ctx, event_type=EVENT, actor_id=None, correlation_id=f"m53-overdue-{row.id}", payload=payload
        )
    return len(rows)


async def sweep_all(sessions: async_sessionmaker[AsyncSession], settings: Settings, now: datetime) -> int:
    async with sessions() as session:
        tenants = list((await session.execute(text("SELECT * FROM nexus_audit_tenants()"))).scalars())
    total = 0
    for tenant_id in tenants:
        try:
            ctx = TenantContext(tenant_id)
            async with tenant_transaction(sessions, ctx, settings, write=True) as session:
                count = await sweep(session, ctx, now)
            total += count
        except ApiError:
            log.info("out-pass sweep skipped tenant")
        except Exception:
            log.warning("out-pass sweep failed for tenant")
    return total
