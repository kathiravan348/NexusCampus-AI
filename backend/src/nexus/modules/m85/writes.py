"""Emergency writes, including append-only offline capture."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.events import emit_event
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Campus, Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m07.models import NotificationTemplate
from nexus.modules.m13.models import Learner
from nexus.modules.m14.models import AuthorisedPickup, GuardianRelationship
from nexus.modules.m47.service import conflict, forbidden
from nexus.modules.m60.models import VisitorPass
from nexus.modules.m60.writes import _constraint_name, _seal
from nexus.modules.m60.writes import invalid_field as invalid_field
from nexus.modules.m85 import service
from nexus.modules.m85.models import (
    CrisisLogEntry,
    EmergencyAiDraft,
    EmergencyBroadcast,
    EmergencyEvent,
    MusterEntry,
    Reunification,
)

if TYPE_CHECKING:
    from nexus.modules.m85.write_router import (
        BroadcastIn,
        CrisisIn,
        DecisionIn,
        EventIn,
        FinishIn,
        MusterIn,
        ReunificationIn,
    )


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    staff_id: str

    async def audit(self, target: str, action: str, row_id: str, *fields: str) -> None:
        ctx = self.auth.ctx
        await ctx.db.flush()
        await record_audit(
            ctx.db,
            ctx.tenant,
            AuditInput(
                action=f"m85.{target}.{action}",
                actor_kind="user",
                actor_id=ctx.user_id,
                target_type=target,
                target_id=row_id,
                changes=changes(*fields),
            ),
        )


def _now() -> datetime:
    now = datetime.now(UTC)
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


async def start(writer: Writer, data: EventIn) -> tuple[EmergencyEvent, bool]:
    ctx = writer.auth.ctx
    # Serialize overlapping starts, including the all-campus case.
    await ctx.db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended("m85:" + ctx.tenant.tenant_id, 0))))
    existing = await _saved(writer, EmergencyEvent, data.client_id, data.device_id)
    if existing is not None:
        return existing, False
    if data.campus_id is not None and await ctx.db.scalar(select(Campus.id).where(Campus.id == data.campus_id)) is None:
        raise invalid_field("campusId")
    stmt = select(EmergencyEvent.id).where(EmergencyEvent.status == "active")
    if data.campus_id is not None:
        stmt = stmt.where((EmergencyEvent.campus_id.is_(None)) | (EmergencyEvent.campus_id == data.campus_id))
    if await ctx.db.scalar(stmt.limit(1)) is not None:
        raise conflict()
    now = _now()
    row = EmergencyEvent(
        id=f"emergency-event-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        campus_id=data.campus_id,
        kind=data.kind,
        mode=data.mode,
        title=data.title,
        status="active",
        started_at=now,
        ended_at=None,
        started_by_staff_profile_id=writer.staff_id,
        client_id=data.client_id,
        device_id=data.device_id,
        created_at=now,
        updated_at=now,
    )
    try:
        async with ctx.db.begin_nested():
            ctx.db.add(row)
            await ctx.db.flush()
    except IntegrityError as exc:
        if _constraint_name(exc) == "uq_emergency_events_tenant_client_id":
            existing = await _saved(writer, EmergencyEvent, data.client_id, data.device_id)
            if existing is not None:
                return existing, False
        raise
    await writer.audit(
        "emergencyEvent", "started", row.id, "campusId", "kind", "mode", "status", "startedAt", "clientId"
    )
    return row, True


async def finish(writer: Writer, row: EmergencyEvent, status: str, data: FinishIn) -> EmergencyEvent:
    existing = await _saved(writer, EmergencyEvent, data.client_id, data.device_id, ending=True)
    if existing is not None:
        # A client id replayed against another event is a conflict, never that event's row.
        if existing.id != row.id:
            raise conflict()
        return existing
    now = _now()
    if row.status != "active" or now < max(row.started_at, row.created_at):
        raise conflict()
    row.status = status
    row.ended_at = row.updated_at = now
    row.ended_client_id = data.client_id
    row.ended_device_id = data.device_id
    row.ended_by_staff_profile_id = writer.staff_id
    await writer.audit("emergencyEvent", status, row.id, "status", "endedAt", "updatedAt")
    return row


async def broadcast(writer: Writer, data: BroadcastIn) -> EmergencyBroadcast:
    ctx = writer.auth.ctx
    event = await service.own_row(writer.auth, EmergencyEvent, data.event_id, lock=True)
    if event.status != "active":
        raise conflict()
    if data.ai_draft_id is not None:
        draft = await ctx.db.scalar(select(EmergencyAiDraft).where(EmergencyAiDraft.id == data.ai_draft_id))
        if (
            draft is None
            or draft.kind != "broadcast_message"
            or draft.event_id != event.id
            or draft.decision not in ("accepted", "edited")
            or draft.text != data.message
        ):
            raise invalid_field("aiDraftId")
    kinds = [kind for kind, audience in service.AUDIENCES.items() if audience in data.audiences]
    people = list(await ctx.db.scalars(select(RoleProfile.person_id).where(RoleProfile.kind.in_(kinds)).distinct()))
    visitors = await ctx.db.scalar(select(func.count()).select_from(VisitorPass)) if "visitors" in data.audiences else 0
    row = EmergencyBroadcast(
        id=f"emergency-broadcast-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        event_id=event.id,
        channels=data.channels,
        audiences=data.audiences,
        message=data.message,
        ai_draft_id=data.ai_draft_id,
        sent_at=_now(),
        sent_by_staff_profile_id=writer.staff_id,
        queued=len(people) + (visitors or 0),
        delivered=0,
        failed=0,
    )
    ctx.db.add(row)
    await writer.audit("emergencyBroadcast", "queued", row.id, "eventId", "channels", "audiences", "queued")
    channels: list[str] = [channel for channel in data.channels if channel in ("push", "sms", "email")]
    await _broadcast_templates(writer, channels)
    await emit_event(
        ctx.db,
        ctx.tenant,
        event_type="m85.broadcast.sent",
        event_id=row.id,
        actor_id=ctx.user_id,
        correlation_id=row.id,
        payload={
            "recipientPersonIds": people,
            "values": {"message": data.message},
            "urgent": True,
            "channels": channels,
        },
    )
    return row


async def _broadcast_templates(writer: Writer, channels: list[str]) -> None:
    ctx = writer.auth.ctx
    subjects = {"en": "Emergency notice", "hi": "आपातकालीन सूचना", "ta": "அவசர அறிவிப்பு"}
    for channel in sorted(set(channels)):
        for locale, subject in subjects.items():
            stmt = (
                insert(NotificationTemplate)
                .values(
                    id=new_id("ntp"),
                    tenant_id=ctx.tenant.tenant_id,
                    event_type="m85.broadcast.sent",
                    channel=channel,
                    locale=locale,
                    subject=subject if channel == "email" else None,
                    body="{message}",
                    version=1,
                    enabled=True,
                    updated_at=_now(),
                )
                .on_conflict_do_nothing(constraint="one_per_event_channel_locale")
                .returning(NotificationTemplate.id)
            )
            inserted = await ctx.db.scalar(stmt)
            if inserted is not None:
                await writer.audit(
                    "notificationTemplate", "created", inserted, "eventType", "channel", "locale", "enabled"
                )


async def crisis(writer: Writer, data: CrisisIn, cipher: FieldCipher) -> CrisisLogEntry:
    ctx = writer.auth.ctx
    event = await service.own_row(writer.auth, EmergencyEvent, data.event_id, lock=True)
    if event.status == "cancelled":
        raise conflict()
    sealed = await _seal(cipher, ctx.tenant.tenant_id, "crisis_log_entries.text", data.text)
    row = CrisisLogEntry(
        id=f"crisis-log-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        event_id=event.id,
        kind=data.kind,
        text=sealed,
        at=_now(),
        author_staff_profile_id=writer.staff_id,
    )
    ctx.db.add(row)
    await writer.audit("crisisLogEntry", "recorded", row.id, "eventId", "kind", "at")
    return row


def ensure_pending(row: EmergencyAiDraft) -> None:
    now = _now()
    if row.decision != "pending" or now < row.created_at:
        raise conflict()


async def decide(writer: Writer, row: EmergencyAiDraft, data: DecisionIn) -> None:
    now = _now()
    row.decision = data.decision
    if data.decision == "edited" and data.text is not None:
        row.text = data.text
    row.decided_at = now
    row.decided_by_staff_profile_id = writer.staff_id
    await writer.audit("emergencyAiDraft", "decided", row.id, "decision", "decidedAt")


async def _saved[Row: (MusterEntry, Reunification, EmergencyEvent)](
    writer: Writer, model: type[Row], client_id: UUID, device_id: str | None, *, ending: bool = False
) -> Row | None:
    ctx = writer.auth.ctx
    # Serialize retries even when a device repeats the client id with a different event.
    scope = f"m85:{ctx.tenant.tenant_id}:{model.__tablename__}:{client_id}"
    await ctx.db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(scope, 0))))
    column = EmergencyEvent.ended_client_id if ending else model.client_id
    existing = await ctx.db.scalar(select(model).where(column == client_id))
    if existing is not None:
        if isinstance(existing, EmergencyEvent):
            staff = existing.ended_by_staff_profile_id if ending else existing.started_by_staff_profile_id
            device = existing.ended_device_id if ending else existing.device_id
        else:
            staff = existing.recorded_by_staff_profile_id
            device = existing.device_id
        if staff != writer.staff_id or device != device_id:
            raise conflict()
    return existing


async def _insert[Row: (MusterEntry, Reunification)](writer: Writer, model: type[Row], row: Row) -> tuple[Row, bool]:
    db = writer.auth.ctx.db
    try:
        async with db.begin_nested():
            db.add(row)
            await db.flush()
    except IntegrityError as exc:
        constraint = _constraint_name(exc)
        if constraint == f"uq_{model.__tablename__}_tenant_client_id":
            stored = await _saved(writer, model, row.client_id, row.device_id)
            if stored is not None:
                return stored, False
        if constraint == "uq_reunifications_tenant_event_learner":
            raise conflict() from None
        raise
    return row, True


async def _roll_event(writer: Writer, event_id: str) -> EmergencyEvent:
    event = await service.own_row(writer.auth, EmergencyEvent, event_id, lock=True)
    if event.status == "cancelled":
        raise conflict()
    return event


async def muster(writer: Writer, data: MusterIn) -> tuple[MusterEntry, bool]:
    existing = await _saved(writer, MusterEntry, data.client_id, data.device_id)
    if existing is not None:
        return existing, False
    ctx = writer.auth.ctx
    event = await _roll_event(writer, data.event_id)
    existing = await _saved(writer, MusterEntry, data.client_id, data.device_id)
    if existing is not None:
        return existing, False
    if (
        data.at > datetime.now(UTC) + timedelta(minutes=5)
        or data.at < event.started_at
        or (event.ended_at is not None and data.at > event.ended_at)
    ):
        raise invalid_field("at")
    if data.person_kind == "visitor":
        if await ctx.db.scalar(select(VisitorPass.id).where(VisitorPass.id == data.person_ref_id)) is None:
            raise invalid_field("personRefId")
    else:
        person = await ctx.db.scalar(
            select(RoleProfile.person_id).where(
                RoleProfile.id == data.person_ref_id, RoleProfile.kind == data.person_kind
            )
        )
        if person is None:
            raise invalid_field("personRefId")
        if data.person_kind == "learner" and data.status == "released":
            release = await ctx.db.scalar(
                select(Reunification.id)
                .join(Learner, Learner.id == Reunification.learner_id)
                .where(Learner.person_id == person, Reunification.event_id == event.id)
                .limit(1)
            )
            if release is None:
                raise invalid_field("status")

    row = MusterEntry(
        id=f"muster-entry-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        recorded_by_staff_profile_id=writer.staff_id,
        **data.model_dump(),
    )
    row, created = await _insert(writer, MusterEntry, row)
    if created:
        await writer.audit("musterEntry", "recorded", row.id, "eventId", "personKind", "status", "at")
    return row, created


async def _check_collector(writer: Writer, data: ReunificationIn, person_id: str) -> None:
    ctx = writer.auth.ctx
    zone = await ctx.db.scalar(select(Institution.time_zone).order_by(Institution.id).limit(1))
    if zone is None:
        raise forbidden()
    day = data.released_at.astimezone(ZoneInfo(zone)).date()
    if data.collector_kind == "guardian":
        allowed = await ctx.db.scalar(
            select(GuardianRelationship.id)
            .where(
                GuardianRelationship.tenant_id == ctx.tenant.tenant_id,
                GuardianRelationship.learner_person_id == person_id,
                GuardianRelationship.guardian_person_id == data.collector_ref_id,
                GuardianRelationship.pickup_right == "allowed",
                GuardianRelationship.effective_from <= day,
                (GuardianRelationship.effective_to.is_(None)) | (GuardianRelationship.effective_to >= day),
            )
            .limit(1)
        )
        if allowed is None:
            raise invalid_field("collectorRefId")
    elif data.collector_kind == "authorised_person":
        allowed = await ctx.db.scalar(
            select(AuthorisedPickup.id).where(
                AuthorisedPickup.tenant_id == ctx.tenant.tenant_id,
                AuthorisedPickup.id == data.collector_ref_id,
                AuthorisedPickup.learner_person_id == person_id,
                AuthorisedPickup.valid_from <= day,
                (AuthorisedPickup.valid_to.is_(None)) | (AuthorisedPickup.valid_to >= day),
            )
        )
        if allowed is None:
            raise invalid_field("collectorRefId")


async def reunify(writer: Writer, data: ReunificationIn) -> tuple[Reunification, bool]:
    existing = await _saved(writer, Reunification, data.client_id, data.device_id)
    if existing is not None:
        return existing, False
    ctx = writer.auth.ctx
    event = await _roll_event(writer, data.event_id)
    existing = await _saved(writer, Reunification, data.client_id, data.device_id)
    if existing is not None:
        return existing, False
    person = await ctx.db.scalar(select(Learner.person_id).where(Learner.id == data.learner_id))
    if person is None:
        raise invalid_field("learnerId")
    await _check_collector(writer, data, person)
    if (
        await ctx.db.scalar(
            select(Reunification.id).where(
                Reunification.event_id == event.id,
                Reunification.learner_id == data.learner_id,
            )
        )
        is not None
    ):
        raise conflict()
    row = Reunification(
        id=f"reunification-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        recorded_by_staff_profile_id=writer.staff_id,
        **data.model_dump(),
    )
    row, created = await _insert(writer, Reunification, row)
    if created:
        await writer.audit(
            "reunification", "recorded", row.id, "eventId", "collectorKind", "verification", "releasedAt"
        )
    return row, created
