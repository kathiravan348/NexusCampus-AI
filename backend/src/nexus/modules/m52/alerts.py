"""Delay alerts to guardians: sent through M07, counted from its delivery log."""

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from nexus.core.events import emit_event
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m07.counts import reached
from nexus.modules.m07.models import NotificationTemplate
from nexus.modules.m13.models import Learner
from nexus.modules.m14.models import GuardianRelationship
from nexus.modules.m47.service import conflict
from nexus.modules.m52.models import DelayAlert, TransportTrip
from nexus.modules.m52.schemas import DelayAlertIn, DelayAlertOut
from nexus.modules.m52.trips import valid_learners
from nexus.modules.m52.writes import Writer

EVENT = "m52.delayAlert.sent"
CHANNELS = ("push", "sms", "email")
_TEXTS = {
    "en": ("Transport is late", "The school transport is about {minutes} minutes late. {message}"),
    "hi": ("वाहन देर से चल रहा है", "स्कूल का वाहन लगभग {minutes} मिनट देर से चल रहा है। {message}"),
    "ta": ("வாகனம் தாமதம்", "பள்ளி வாகனம் சுமார் {minutes} நிமிடம் தாமதமாக வருகிறது. {message}"),
}


async def _templates(writer: Writer, now: datetime) -> None:
    """The first alert of an institution adds the default texts; texts that staff changed or switched off stay."""
    for channel in CHANNELS:
        for locale, (subject, body) in _TEXTS.items():
            template = insert(NotificationTemplate).values(
                id=new_id("ntp"),
                tenant_id=writer.tenant_id,
                event_type=EVENT,
                channel=channel,
                locale=locale,
                subject=subject if channel == "email" else None,
                body=body,
                version=1,
                enabled=True,
                updated_at=now,
            )
            inserted = await writer.auth.ctx.db.scalar(
                template.on_conflict_do_nothing(constraint="one_per_event_channel_locale").returning(
                    NotificationTemplate.id
                )
            )
            if inserted is not None:
                await writer.audit("notificationTemplate", inserted, "eventType", "channel", "locale", "enabled")


async def alert(writer: Writer, data: DelayAlertIn) -> DelayAlertOut:
    ctx = writer.auth.ctx
    trip = await writer.get(TransportTrip, data.trip_id, lock=True)
    if trip.status not in ("scheduled", "running"):
        raise conflict()
    persons = select(Learner.person_id).where(Learner.id.in_(valid_learners(trip)))
    guardians = sorted(
        await ctx.db.scalars(
            select(GuardianRelationship.guardian_person_id)
            .where(GuardianRelationship.learner_person_id.in_(persons))
            .distinct()
        )
    )
    now = datetime.now(UTC)
    row = DelayAlert(
        id=f"delay-alert-{uuid4()}",
        tenant_id=writer.tenant_id,
        sent_at=now,
        sent_by_staff_profile_id=writer.staff_id,
        recipients=len(guardians),
        **data.model_dump(),
    )
    ctx.db.add(row)
    out = _out(row, (0, 0))
    await writer.audit("delayAlert", row.id, *out.model_dump(by_alias=True, exclude={"delivered", "failed"}))
    await _templates(writer, now)
    await emit_event(
        ctx.db,
        ctx.tenant,
        event_type=EVENT,
        event_id=row.id,
        actor_id=ctx.user_id,
        correlation_id=row.id,
        payload={
            "recipientPersonIds": guardians,
            "values": {"minutes": data.delay_minutes, "message": data.message},
            "channels": list(CHANNELS),
        },
    )
    return out


def _out(row: DelayAlert, counts: tuple[int, int]) -> DelayAlertOut:
    stored = {name: getattr(row, name) for name in DelayAlertOut.model_fields if name not in ("delivered", "failed")}
    return DelayAlertOut.model_validate({**stored, "delivered": counts[0], "failed": counts[1]})


async def with_counts(auth: Authorized, rows: Sequence[DelayAlert]) -> list[DelayAlertOut]:
    counts = await reached(auth.ctx.db, auth.ctx.tenant.tenant_id, [row.id for row in rows])
    return [_out(row, counts.get(row.id, (0, 0))) for row in rows]
