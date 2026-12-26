"""One way for background work to tell people something: a fixed text per language and no values (V-7)."""

from collections.abc import Mapping, Sequence
from datetime import datetime

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.events import emit_event
from nexus.core.ids import new_id
from nexus.core.tenancy import TenantContext
from nexus.modules.m07.models import NotificationTemplate

CHANNELS = ("push", "email")
#: Language → subject and text.
Messages = Mapping[str, tuple[str, str]]


async def tell(
    session: AsyncSession,
    ctx: TenantContext,
    event: str,
    messages: Messages,
    people: Sequence[str],
    correlation_id: str,
    now: datetime,
) -> None:
    """Adds the texts the first time (an institution can change them afterwards), then sends to `people`."""
    for channel in CHANNELS:
        for locale, (subject, body) in messages.items():
            template = insert(NotificationTemplate).values(
                id=new_id("ntp"),
                tenant_id=ctx.tenant_id,
                event_type=event,
                channel=channel,
                locale=locale,
                subject=subject if channel == "email" else None,
                body=body,
                version=1,
                enabled=True,
                updated_at=now,
            )
            await session.execute(template.on_conflict_do_nothing(constraint="one_per_event_channel_locale"))
    payload = {"recipientPersonIds": list(people), "values": {}, "channels": list(CHANNELS)}
    await emit_event(session, ctx, event_type=event, actor_id=None, correlation_id=correlation_id, payload=payload)
