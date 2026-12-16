"""Read-only M90 governance routes: bodies, meetings, resolutions, minutes and AI summaries (NEX-453)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import forbidden, read_page
from nexus.modules.m90 import service
from nexus.modules.m90.models import (
    GovernanceBody,
    GovernanceMeeting,
    GovernanceMinutes,
    GovernanceMinutesAiSummary,
    GovernanceResolution,
)
from nexus.modules.m90.schemas import (
    GovernanceBodyOut,
    GovernanceMeetingOut,
    GovernanceMinutesAiSummaryOut,
    GovernanceMinutesOut,
    GovernanceResolutionOut,
)

router = APIRouter(prefix="/api/v1", tags=["m90"])
Entitled = Annotated[Authorized, Depends(require(None, "M90"), scope="function")]
Manage = Annotated[Authorized, Depends(require(service.GOVERNANCE_MANAGE, "M90"), scope="function")]


def _reader(auth: Entitled) -> Authorized:
    if not (auth.grants.has(service.GOVERNANCE_READ) or service.can_manage(auth)):
        raise forbidden()
    return auth


Read = Annotated[Authorized, Depends(_reader)]
Paging = Annotated[PageQuery, Depends(page_query)]
BodyFilter = Annotated[str | None, Query(alias="bodyId")]
MeetingFilter = Annotated[str | None, Query(alias="meetingId")]
MinutesFilter = Annotated[str | None, Query(alias="minutesId")]


@router.get("/governance-bodies")
async def bodies(auth: Read, page: Paging) -> Page[GovernanceBodyOut]:
    return await read_page(auth, select(GovernanceBody).order_by(GovernanceBody.id), GovernanceBodyOut, page)


@router.get("/governance-meetings")
async def meetings(auth: Read, page: Paging, body_id: BodyFilter = None) -> Page[GovernanceMeetingOut]:
    statement = select(GovernanceMeeting).order_by(GovernanceMeeting.id)
    if matched := (body_id or "").strip():
        await service.body(auth, matched)
        statement = statement.where(GovernanceMeeting.body_id == matched)
    return await read_page(auth, statement, GovernanceMeetingOut, page)


@router.get("/governance-meetings/{meeting_id}")
async def meeting(auth: Read, meeting_id: str) -> GovernanceMeetingOut:
    return GovernanceMeetingOut.model_validate(await service.meeting(auth, meeting_id), from_attributes=True)


@router.get("/governance-resolutions")
async def resolutions(auth: Read, page: Paging, meeting_id: MeetingFilter = None) -> Page[GovernanceResolutionOut]:
    statement = select(GovernanceResolution).order_by(GovernanceResolution.id)
    if matched := (meeting_id or "").strip():
        await service.meeting(auth, matched)
        statement = statement.where(GovernanceResolution.meeting_id == matched)
    return await read_page(auth, statement, GovernanceResolutionOut, page)


@router.get("/governance-minutes")
async def minutes_list(auth: Read, page: Paging, meeting_id: MeetingFilter = None) -> Page[GovernanceMinutesOut]:
    statement = service.visible_minutes(auth).order_by(GovernanceMinutes.id)
    if matched := (meeting_id or "").strip():
        await service.meeting(auth, matched)
        statement = statement.where(GovernanceMinutes.meeting_id == matched)
    return await read_page(auth, statement, GovernanceMinutesOut, page)


@router.get("/governance-minutes/{minutes_id}")
async def minutes(auth: Read, minutes_id: str) -> GovernanceMinutesOut:
    return GovernanceMinutesOut.model_validate(await service.minutes(auth, minutes_id), from_attributes=True)


@router.get("/governance-minutes-ai-summaries")
async def ai_summaries(
    auth: Manage, page: Paging, minutes_id: MinutesFilter = None
) -> Page[GovernanceMinutesAiSummaryOut]:
    statement = select(GovernanceMinutesAiSummary).order_by(GovernanceMinutesAiSummary.id)
    if matched := (minutes_id or "").strip():
        await service.minutes(auth, matched, visible=False)
        statement = statement.where(GovernanceMinutesAiSummary.minutes_id == matched)
    return await read_page(auth, statement, GovernanceMinutesAiSummaryOut, page)
