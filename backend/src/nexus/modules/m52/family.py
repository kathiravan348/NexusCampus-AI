"""Family-only bus timeline and minimal, revocable notifications."""

from datetime import UTC, datetime
from typing import Literal

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.events import emit_event
from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m07.models import NotificationTemplate
from nexus.modules.m52.models import BoardingScan
from nexus.modules.m52.writes import Writer
from nexus.modules.m56.writes import Writer as AuditWriter

EVENT = "m52.busMessage.sent"
_TEXTS = {
    "en": "A new bus update is available in Transport.",
    "hi": "परिवहन में बस की नई जानकारी उपलब्ध है।",
    "ta": "போக்குவரத்துப் பகுதியில் புதிய பேருந்து தகவல் உள்ளது.",
}


class BusMessage(Contract):
    id: str
    name: str
    event: Literal["boarded", "alighted", "arrived"]
    at: datetime


# Explicit responsibility, in the learner's local calendar. Legacy links alone are insufficient.
_LINKS = """
FROM boarding_scans b
JOIN learners l ON b.learner_id=l.id AND b.tenant_id=l.tenant_id
JOIN institutions i ON i.id=l.institution_id AND i.tenant_id=l.tenant_id
JOIN guardian_relationships g ON g.learner_person_id=l.person_id AND g.tenant_id=l.tenant_id
JOIN transport_trips t ON t.id=b.trip_id AND t.tenant_id=b.tenant_id
JOIN transport_routes r ON r.id=t.route_id AND r.tenant_id=t.tenant_id
JOIN people p ON p.id=l.person_id AND p.tenant_id=l.tenant_id
WHERE g.parental_responsibility AND g.pickup_right <> 'court_restricted'
AND (now() AT TIME ZONE i.time_zone)::date BETWEEN g.effective_from AND coalesce(g.effective_to,'infinity'::date)
AND (b.at AT TIME ZONE i.time_zone)::date >= g.effective_from
AND b.event IN ('boarded','alighted')
"""


async def recipients(db: AsyncSession, scan_id: str) -> list[str]:
    query = sa.text("SELECT DISTINCT g.guardian_person_id " + _LINKS + " AND b.id=:id ORDER BY 1")
    return list(await db.scalars(query, {"id": scan_id}))


async def notify(writer: Writer, scan: BoardingScan) -> None:
    if scan.event == "absent":
        return
    await _send(writer, scan.id, EVENT, _TEXTS)


async def notify_transfer(writer: Writer, source: str) -> None:
    await _send(
        writer,
        source,
        "m52.busTransfer.sent",
        {
            "en": "A bus transfer was confirmed. Check Transport for updates.",
            "hi": "बस बदलने की पुष्टि हुई। जानकारी के लिए परिवहन देखें।",
            "ta": "பேருந்து மாற்றம் உறுதியானது. போக்குவரத்துப் பகுதியைப் பார்க்கவும்.",
        },
    )


async def ensure_push_templates(writer: Writer | AuditWriter, event: str, texts: dict[str, str]) -> None:
    """Default push texts on first use; a text the institution changed stays."""
    ctx = writer.auth.ctx
    for locale, body in texts.items():
        stmt = insert(NotificationTemplate).values(
            id=new_id("ntp"),
            tenant_id=ctx.tenant.tenant_id,
            event_type=event,
            channel="push",
            locale=locale,
            body=body,
            version=1,
            enabled=True,
            updated_at=datetime.now(UTC),
        )
        created = await ctx.db.scalar(
            stmt.on_conflict_do_nothing(constraint="one_per_event_channel_locale").returning(NotificationTemplate.id)
        )
        if created:
            await writer.audit("notificationTemplate", created, "eventType", "channel", "locale", "enabled")


async def _send(writer: Writer, source: str, event: str, texts: dict[str, str]) -> None:
    ctx = writer.auth.ctx
    event_id = source if event == EVENT else "transfer-" + source
    persons = await recipients(ctx.db, source)
    if not persons:
        return
    await ensure_push_templates(writer, event, texts)
    await emit_event(
        ctx.db,
        ctx.tenant,
        event_type=event,
        event_id=event_id,
        actor_id=ctx.user_id,
        correlation_id=event_id,
        payload={"recipientPersonIds": persons, "channels": ["push"]},
    )


async def timeline(auth: Authorized, page: PageQuery) -> Page[BusMessage]:
    fields = """SELECT DISTINCT b.id, coalesce(nullif(p.preferred_name,''),p.legal_name) AS name,
    CASE WHEN b.event='alighted' AND r.direction='to_campus' AND t.status='completed'
        AND EXISTS (SELECT 1 FROM boarding_scans prior WHERE prior.tenant_id=b.tenant_id
             AND prior.trip_id=b.trip_id AND prior.learner_id=b.learner_id
             AND prior.event='boarded' AND prior.at<=b.at)
        THEN 'arrived' ELSE b.event END AS event,b.at """
    query = fields + _LINKS + " AND g.guardian_person_id=:person"
    params = {"person": auth.ctx.person_id, "size": page.page_size, "offset": page.offset}
    db = auth.ctx.db
    count = "SELECT count(DISTINCT b.id) " + _LINKS + " AND g.guardian_person_id=:person"
    total = await db.scalar(sa.text(count), params)
    rows = await db.execute(sa.text(query + " ORDER BY b.at DESC,b.id DESC LIMIT :size OFFSET :offset"), params)
    return Page.of([BusMessage.model_validate(row) for row in rows.mappings()], total or 0, page)
