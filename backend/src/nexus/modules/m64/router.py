"""M64 reads."""

from datetime import date
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func, or_, select

from nexus.core.ordering import next_first
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m01.models import Institution
from nexus.modules.m47.service import forbidden, read_page
from nexus.modules.m52.service import active_filter, own_learners
from nexus.modules.m54.service import mapped_page
from nexus.modules.m60.service import invalid_query
from nexus.modules.m61.service import audit
from nexus.modules.m64 import service
from nexus.modules.m64.models import (
    CampusEvent,
    Club,
    ClubMembership,
    EventPlanDraft,
    EventRegistration,
    House,
    HousePoint,
)
from nexus.modules.m64.schemas import (
    CampusEventOut,
    ClubMembershipOut,
    ClubOut,
    EventPlanDraftOut,
    EventRegistrationOut,
    HouseOut,
    HousePointOut,
)
from nexus.modules.m64.service import filter_value

router = APIRouter(prefix="/api/v1", tags=["m64"])
Read = Annotated[Authorized, Depends(require(service.READ, "M64"), scope="function")]
Manage = Annotated[Authorized, Depends(require(service.MANAGE, "M64"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
EventId = Annotated[str | None, Query(alias="eventId")]


def day_filter(value: str | None, key: str) -> date | None:
    value = filter_value(value, key)
    if value is None:
        return None
    try:
        parsed = date.fromisoformat(value)
        if parsed.isoformat() != value:
            raise ValueError
        return parsed
    except ValueError:
        raise invalid_query(key, "Invalid filter value") from None


@router.get("/campus-events")
async def events(
    auth: Read,
    page: Paging,
    kind: str | None = None,
    status: str | None = None,
    from_date: Annotated[str | None, Query(alias="from")] = None,
    to_date: Annotated[str | None, Query(alias="to")] = None,
) -> Page[CampusEventOut]:
    kind = filter_value(kind, "kind", ("academic", "cultural", "sports", "community", "open_day", "other"))
    status = filter_value(status, "status", ("draft", "published", "cancelled", "completed"))
    start, end = day_filter(from_date, "from"), day_filter(to_date, "to")
    stmt = select(CampusEvent).order_by(*next_first(CampusEvent.starts_at), CampusEvent.id)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(CampusEvent.status != "draft")
    if kind is not None:
        stmt = stmt.where(CampusEvent.kind == kind)
    if status is not None:
        stmt = stmt.where(CampusEvent.status == status)
    if start is not None or end is not None:
        zone = await auth.ctx.db.scalar(select(Institution.time_zone).order_by(Institution.id).limit(1))
        if zone is None:
            raise forbidden()
        day = func.date(func.timezone(str(ZoneInfo(zone)), CampusEvent.starts_at))
        if start is not None:
            stmt = stmt.where(day >= start)
        if end is not None:
            stmt = stmt.where(day <= end)
    return await read_page(auth, stmt, CampusEventOut, page)


@router.get("/clubs")
async def clubs(auth: Read, page: Paging, active: str | None = None) -> Page[ClubOut]:
    enabled = active_filter(active)
    stmt = select(Club).order_by(Club.name, Club.id)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(Club.active.is_(True))
    if enabled is not None:
        stmt = stmt.where(Club.active == enabled)
    return await mapped_page(auth, stmt, page, service.club_out)


@router.get("/houses")
async def houses(auth: Read, page: Paging, active: str | None = None) -> Page[HouseOut]:
    enabled = active_filter(active)
    stmt = select(House).order_by(House.name, House.id)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(House.active.is_(True))
    if enabled is not None:
        stmt = stmt.where(House.active == enabled)
    return await read_page(auth, stmt, HouseOut, page)


@router.get("/club-memberships")
async def memberships(
    auth: Read,
    page: Paging,
    club_id: Annotated[str | None, Query(alias="clubId")] = None,
    learner_id: Annotated[str | None, Query(alias="learnerId")] = None,
) -> Page[ClubMembershipOut]:
    club_id = filter_value(club_id, "clubId")
    learner_id = filter_value(learner_id, "learnerId")
    stmt = select(ClubMembership).order_by(
        ClubMembership.left_on.is_not(None), ClubMembership.joined_on.desc(), ClubMembership.id
    )
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(
            or_(
                ClubMembership.club_id.in_(await service.led_clubs(auth)),
                ClubMembership.learner_id.in_(own_learners(auth)),
            )
        )
    if club_id is not None:
        stmt = stmt.where(ClubMembership.club_id == club_id)
    if learner_id is not None:
        stmt = stmt.where(ClubMembership.learner_id == learner_id)
    return await read_page(auth, stmt, ClubMembershipOut, page)


@router.get("/event-registrations")
async def registrations(
    auth: Read, page: Paging, event_id: EventId = None, status: str | None = None
) -> Page[EventRegistrationOut]:
    event_id = filter_value(event_id, "eventId")
    status = filter_value(status, "status", ("registered", "waitlisted", "cancelled", "attended", "no_show"))
    stmt = (await service.registration_scope(auth)).order_by(EventRegistration.created_at.desc(), EventRegistration.id)
    if event_id is not None:
        stmt = stmt.where(EventRegistration.event_id == event_id)
    if status is not None:
        stmt = stmt.where(EventRegistration.status == status)
    return await mapped_page(auth, stmt, page, service.registration_out)


@router.get("/house-points")
async def points(
    auth: Read,
    page: Paging,
    request: Request,
    event_id: EventId = None,
    house_id: Annotated[str | None, Query(alias="houseId")] = None,
) -> Page[HousePointOut]:
    event_id = filter_value(event_id, "eventId")
    house_id = filter_value(house_id, "houseId")
    stmt = select(HousePoint).order_by(HousePoint.at.desc(), HousePoint.id)
    if event_id is not None:
        stmt = stmt.where(HousePoint.event_id == event_id)
    if house_id is not None:
        stmt = stmt.where(HousePoint.house_id == house_id)

    async def mapper(auth: Authorized, row: HousePoint) -> HousePointOut:
        return await service.reveal(auth, row, request.app.state.field_cipher)

    result = await mapped_page(auth, stmt, page, mapper)
    await audit(auth, service.READ, "housePoint", None)
    return result


@router.get("/event-plan-drafts")
async def drafts(
    auth: Manage, page: Paging, event_id: EventId = None, decision: str | None = None
) -> Page[EventPlanDraftOut]:
    event_id = filter_value(event_id, "eventId")
    decision = filter_value(decision, "decision", ("pending", "accepted", "edited", "rejected"))
    stmt = select(EventPlanDraft).order_by(EventPlanDraft.created_at.desc(), EventPlanDraft.id)
    if event_id is not None:
        stmt = stmt.where(EventPlanDraft.event_id == event_id)
    if decision is not None:
        stmt = stmt.where(EventPlanDraft.decision == decision)
    return await read_page(auth, stmt, EventPlanDraftOut, page)
