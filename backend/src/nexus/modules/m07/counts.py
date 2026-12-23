"""How many people a notice reached, from the delivery log."""

from collections.abc import Sequence

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.modules.m07.models import NotificationDelivery


async def reached(db: AsyncSession, tenant_id: str, event_ids: Sequence[str]) -> dict[str, tuple[int, int]]:
    """Per event: people reached on at least one channel, and people reached on none so far tried."""
    delivery = NotificationDelivery
    successful = func.count().filter(delivery.status.in_(("sent", "delivered"))) > 0
    recipients = (
        select(delivery.event_id, delivery.recipient_person_id, successful.label("successful"))
        .where(delivery.event_id.in_(event_ids), delivery.tenant_id == tenant_id)
        .group_by(delivery.event_id, delivery.recipient_person_id)
        .subquery()
    )
    rows = await db.execute(
        select(
            recipients.c.event_id,
            func.count().filter(recipients.c.successful),
            func.count().filter(~recipients.c.successful),
        ).group_by(recipients.c.event_id)
    )
    return {event: (delivered, failed) for event, delivered, failed in rows}
