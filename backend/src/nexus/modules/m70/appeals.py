"""Sending an approved appeal through M07 to alumni who agreed to be contacted (D281)."""

from collections.abc import Sequence
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from nexus.core.events import emit_event
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m07.counts import reached
from nexus.modules.m07.models import NotificationTemplate
from nexus.modules.m47.service import conflict
from nexus.modules.m56.writes import Writer
from nexus.modules.m70 import service
from nexus.modules.m70.models import Alumnus, Campaign, Draft, Segment
from nexus.modules.m70.outreach_schemas import AppealSendIn, DraftOut

EVENT = "m70.appeal.sent"
CHANNEL = "email"


async def _template(writer: Writer, now: datetime) -> None:
    """The frame around the approved text. It adds no words, so one language serves every draft."""
    inserted = await writer.auth.ctx.db.scalar(
        insert(NotificationTemplate)
        .values(
            id=new_id("ntp"),
            tenant_id=writer.auth.ctx.tenant.tenant_id,
            event_type=EVENT,
            channel=CHANNEL,
            locale="en",
            subject="{subject}",
            body="{message}",
            version=1,
            enabled=True,
            updated_at=now,
        )
        .on_conflict_do_nothing(constraint="one_per_event_channel_locale")
        .returning(NotificationTemplate.id)
    )
    if inserted is not None:
        await writer.audit("notificationTemplate", inserted, "eventType", "channel", "locale", "enabled")


async def _audience(writer: Writer, body: AppealSendIn) -> tuple[list[str], int]:
    """People to write to, and how many consenting alumni have no person record to write to."""
    chosen = select(Alumnus.person_id).where(Alumnus.id.in_(service.consenting()))
    if body.segment_id is not None:
        segment = await service.row_of(writer.auth, Segment, body.segment_id)
        if segment.decision != "accepted":
            raise conflict()
        chosen = chosen.where(Alumnus.id.in_(segment.alumnus_ids))
    found = list(await writer.auth.ctx.db.scalars(chosen))
    return sorted({person for person in found if person is not None}), found.count(None)


async def send(writer: Writer, row: Draft, body: AppealSendIn) -> DraftOut:
    ctx = writer.auth.ctx
    campaign = await service.row_of(writer.auth, Campaign, row.campaign_id)
    if row.decision not in ("accepted", "edited") or row.sent_at is not None or campaign.status != "live":
        raise conflict()
    people, not_reachable = await _audience(writer, body)
    if not people:
        raise conflict()
    now = datetime.now(UTC)
    row.sent_at = now
    row.sent_by_staff_profile_id = writer.staff_id
    row.sent_segment_id = body.segment_id
    row.recipients = len(people)
    row.not_reachable = not_reachable
    await writer.audit(
        "appealDraft", row.id, "sentAt", "sentByStaffProfileId", "segmentId", "recipients", "notReachable"
    )
    await _template(writer, now)
    await emit_event(
        ctx.db,
        ctx.tenant,
        event_type=EVENT,
        event_id=row.id,
        actor_id=ctx.user_id,
        correlation_id=row.id,
        payload={
            "recipientPersonIds": people,
            "values": {"subject": row.subject, "message": row.body},
            "channels": [CHANNEL],
        },
    )
    return DraftOut.of(row, (0, 0))


async def with_counts(auth: Authorized, rows: Sequence[Draft]) -> list[DraftOut]:
    sent = [row.id for row in rows if row.sent_at is not None]
    counts = await reached(auth.ctx.db, auth.ctx.tenant.tenant_id, sent) if sent else {}
    return [DraftOut.of(row, counts.get(row.id, (0, 0))) for row in rows]
