"""M85 emergency reads."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import Select, func, select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.core.schemas import Contract
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m07.models import NotificationDelivery
from nexus.modules.m47.service import forbidden
from nexus.modules.m60.service import invalid_query, parse_enum, parse_window, require_learner
from nexus.modules.m85 import service
from nexus.modules.m85.models import (
    CrisisLogEntry,
    EmergencyAiDraft,
    EmergencyBroadcast,
    EmergencyEvent,
    MusterEntry,
    Reunification,
)
from nexus.modules.m85.schemas import (
    CrisisLogEntryOut,
    EmergencyAiDraftOut,
    EmergencyBroadcastOut,
    EmergencyEventOut,
    MusterEntryOut,
    ReunificationOut,
)

router = APIRouter(prefix="/api/v1", tags=["m85"])
Entitled = Annotated[Authorized, Depends(require(None, "M85"), scope="function")]
Read = Annotated[Authorized, Depends(require(service.READ, "M85"), scope="function")]
Manage = Annotated[Authorized, Depends(require(service.MANAGE, "M85"), scope="function")]
Muster = Annotated[Authorized, Depends(require(service.MUSTER, "M85"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
EventFilter = Annotated[str | None, Query(alias="eventId")]


def draft_reader(auth: Entitled) -> Authorized:
    if not (auth.grants.has(service.MANAGE) or auth.grants.has(service.SEND)):
        raise forbidden()
    return auth


DraftRead = Annotated[Authorized, Depends(draft_reader)]


async def _page[Row, Out: Contract](
    auth: Authorized, paging: PageQuery, statement: Select[Row], schema: type[Out]
) -> Page[Out]:
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(statement.limit(paging.page_size).offset(paging.offset))
    return Page.of([schema.model_validate(row, from_attributes=True) for row in rows], total, paging)


async def _event_filter(auth: Authorized, event_id: str | None) -> None:
    if event_id is not None:
        await service.own_row(auth, EmergencyEvent, event_id)


@router.get("/emergency-events")
async def events(
    auth: Read,
    page: Paging,
    status: str | None = None,
    mode: str | None = None,
    from_at: Annotated[str | None, Query(alias="from")] = None,
    to_at: Annotated[str | None, Query(alias="to")] = None,
) -> Page[EmergencyEventOut]:
    status = parse_enum(status, "status", frozenset({"active", "ended", "cancelled"}))
    mode = parse_enum(mode, "mode", frozenset({"drill", "real"}))
    start, end = parse_window(from_at, to_at)
    stmt = select(EmergencyEvent).order_by(EmergencyEvent.started_at.desc(), EmergencyEvent.id)
    if status is not None:
        stmt = stmt.where(EmergencyEvent.status == status)
    if mode is not None:
        stmt = stmt.where(EmergencyEvent.mode == mode)
    if start is not None:
        stmt = stmt.where(EmergencyEvent.started_at >= start)
    if end is not None:
        stmt = stmt.where(EmergencyEvent.started_at <= end)
    return await _page(auth, page, stmt, EmergencyEventOut)


@router.get("/emergency-events/{event_id}")
async def event(auth: Read, event_id: str) -> EmergencyEventOut:
    return EmergencyEventOut.model_validate(await service.own_row(auth, EmergencyEvent, event_id), from_attributes=True)


@router.get("/emergency-broadcasts")
async def broadcasts(auth: Read, page: Paging, event_id: EventFilter = None) -> Page[EmergencyBroadcastOut]:
    await _event_filter(auth, event_id)
    stmt = select(EmergencyBroadcast).order_by(EmergencyBroadcast.sent_at, EmergencyBroadcast.id)
    if event_id is not None:
        stmt = stmt.where(EmergencyBroadcast.event_id == event_id)
    if not auth.grants.has(service.MUSTER):
        kinds = await auth.ctx.db.scalars(select(RoleProfile.kind).where(RoleProfile.person_id == auth.ctx.person_id))
        audiences = [service.AUDIENCES[kind] for kind in kinds if kind in service.AUDIENCES]
        stmt = stmt.where(EmergencyBroadcast.audiences.overlap(audiences))
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(stmt.order_by(None).subquery()))).scalar_one()
    rows = list(await db.scalars(stmt.limit(page.page_size).offset(page.offset)))
    delivery = NotificationDelivery
    successful = func.count().filter(delivery.status.in_(("sent", "delivered"))) > 0
    recipients = (
        select(delivery.event_id, delivery.recipient_person_id, successful.label("successful"))
        .where(delivery.event_id.in_([row.id for row in rows]), delivery.tenant_id == auth.ctx.tenant.tenant_id)
        .group_by(delivery.event_id, delivery.recipient_person_id)
        .subquery()
    )
    counts = await db.execute(
        select(
            recipients.c.event_id,
            func.count().filter(recipients.c.successful),
            func.count().filter(~recipients.c.successful),
        ).group_by(recipients.c.event_id)
    )
    by_id = {event: (delivered, failed) for event, delivered, failed in counts}
    items = []
    for row in rows:
        delivered, failed = by_id.get(row.id, (0, 0))
        values = {
            name: getattr(row, name)
            for name in EmergencyBroadcastOut.model_fields
            if name not in ("delivered", "failed")
        }
        items.append(EmergencyBroadcastOut.model_validate({**values, "delivered": delivered, "failed": failed}))
    return Page.of(items, total, page)


@router.get("/muster-entries")
async def muster_entries(
    auth: Muster,
    page: Paging,
    event_id: EventFilter = None,
    person_kind: Annotated[str | None, Query(alias="personKind")] = None,
    latest: str | None = None,
) -> Page[MusterEntryOut]:
    await _event_filter(auth, event_id)
    person_kind = parse_enum(person_kind, "personKind", frozenset({"learner", "staff", "visitor"}))
    if latest not in (None, "true", "false"):
        raise invalid_query("latest", "Must be true or false")
    stmt = select(MusterEntry).order_by(MusterEntry.at, MusterEntry.id)
    if latest == "true":
        ranked = select(
            MusterEntry.id,
            func.row_number()
            .over(
                partition_by=(MusterEntry.event_id, MusterEntry.person_kind, MusterEntry.person_ref_id),
                order_by=(MusterEntry.at.desc(), MusterEntry.id),
            )
            .label("rank"),
        ).subquery()
        stmt = stmt.where(MusterEntry.id.in_(select(ranked.c.id).where(ranked.c.rank == 1)))
    if event_id is not None:
        stmt = stmt.where(MusterEntry.event_id == event_id)
    if person_kind is not None:
        stmt = stmt.where(MusterEntry.person_kind == person_kind)
    return await _page(auth, page, stmt, MusterEntryOut)


@router.get("/reunifications")
async def reunifications(
    auth: Muster,
    page: Paging,
    event_id: EventFilter = None,
    learner_id: Annotated[str | None, Query(alias="learnerId")] = None,
) -> Page[ReunificationOut]:
    await _event_filter(auth, event_id)
    await require_learner(auth, learner_id)
    stmt = select(Reunification).order_by(Reunification.released_at, Reunification.id)
    if event_id is not None:
        stmt = stmt.where(Reunification.event_id == event_id)
    if learner_id is not None:
        stmt = stmt.where(Reunification.learner_id == learner_id)
    return await _page(auth, page, stmt, ReunificationOut)


@router.get("/crisis-log")
async def crisis_log(
    auth: Manage, page: Paging, request: Request, event_id: EventFilter = None
) -> Page[CrisisLogEntryOut]:
    await _event_filter(auth, event_id)
    stmt = select(CrisisLogEntry).order_by(CrisisLogEntry.at, CrisisLogEntry.id)
    if event_id is not None:
        stmt = stmt.where(CrisisLogEntry.event_id == event_id)
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(stmt.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(stmt.limit(page.page_size).offset(page.offset))
    cipher: FieldCipher = request.app.state.field_cipher
    return Page.of([await service.crisis_out(row, cipher) for row in rows], total, page)


@router.get("/emergency-ai-drafts")
async def drafts(
    auth: DraftRead, page: Paging, event_id: EventFilter = None, decision: str | None = None
) -> Page[EmergencyAiDraftOut]:
    await _event_filter(auth, event_id)
    decision = parse_enum(decision, "decision", frozenset({"pending", "accepted", "edited", "rejected"}))
    stmt = select(EmergencyAiDraft).order_by(EmergencyAiDraft.id)
    if event_id is not None:
        stmt = stmt.where(EmergencyAiDraft.event_id == event_id)
    if decision is not None:
        stmt = stmt.where(EmergencyAiDraft.decision == decision)
    return await _page(auth, page, stmt, EmergencyAiDraftOut)


@router.get("/emergency-ai-drafts/{draft_id}")
async def draft(auth: DraftRead, draft_id: str) -> EmergencyAiDraftOut:
    return EmergencyAiDraftOut.model_validate(
        await service.own_row(auth, EmergencyAiDraft, draft_id), from_attributes=True
    )
