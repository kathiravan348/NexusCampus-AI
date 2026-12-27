"""M92 short messages on the phone. None of them names a camera, a place or a recorder."""

from collections.abc import Mapping, Sequence
from datetime import datetime

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.events import emit_event
from nexus.core.ids import new_id
from nexus.core.tenancy import TenantContext
from nexus.modules.m07.models import NotificationTemplate


async def tell(
    session: AsyncSession,
    ctx: TenantContext,
    event: str,
    texts: Mapping[str, str],
    people: Sequence[str],
    source: str,
    now: datetime,
) -> None:
    for locale, body in texts.items():
        template = insert(NotificationTemplate).values(
            id=new_id("ntp"),
            tenant_id=ctx.tenant_id,
            event_type=event,
            channel="push",
            locale=locale,
            body=body,
            version=1,
            enabled=True,
            updated_at=now,
        )
        await session.execute(template.on_conflict_do_nothing(constraint="one_per_event_channel_locale"))
    payload = {"recipientPersonIds": list(people), "values": {}, "urgent": False, "channels": ["push"]}
    await emit_event(session, ctx, event_type=event, actor_id=None, correlation_id=source, payload=payload)
