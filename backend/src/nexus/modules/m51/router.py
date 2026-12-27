"""M51 cover reads. Suggestions and staff loads require cover management access."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import forbidden, read_page
from nexus.modules.m51 import service
from nexus.modules.m51.models import CoverAssignment, CoverFairnessRule, CoverProposal, CoverRequest
from nexus.modules.m51.schemas import (
    CoverAssignmentOut,
    CoverFairnessRuleOut,
    CoverLoadOut,
    CoverProposalOut,
    CoverRequestOut,
)

router = APIRouter(prefix="/api/v1", tags=["m51"])
Entitled = Annotated[Authorized, Depends(require(None, "M51"), scope="function")]


def _cover_reader(auth: Entitled) -> Authorized:
    if not (auth.grants.has(service.READ) or auth.grants.has(service.MANAGE)):
        raise forbidden()
    return auth


Read = Annotated[Authorized, Depends(_cover_reader)]
Manage = Annotated[Authorized, Depends(require(service.MANAGE, "M51"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
RequestFilter = Annotated[str | None, Query(alias="coverRequestId")]
WeekFilter = Annotated[str | None, Query(alias="weekStart")]


@router.get("/cover-requests")
async def requests(auth: Read, page: Paging, date: str | None = None) -> Page[CoverRequestOut]:
    requested_date = service.date_filter(date)
    statement = select(CoverRequest).order_by(CoverRequest.date.desc(), CoverRequest.id)
    if requested_date is not None:
        statement = statement.where(CoverRequest.date == requested_date)
    return await read_page(auth, statement, CoverRequestOut, page)


@router.get("/cover-requests/{request_id}")
async def request(auth: Read, request_id: str) -> CoverRequestOut:
    row = await service.request_row(auth, request_id)
    return CoverRequestOut.model_validate(row, from_attributes=True)


@router.get("/cover-assignments")
async def assignments(
    auth: Read, page: Paging, request_id: RequestFilter = None, date: str | None = None
) -> Page[CoverAssignmentOut]:
    day = service.date_filter(date)
    statement = select(CoverAssignment).order_by(CoverAssignment.id)
    if request_id := (request_id or "").strip():
        await service.request_row(auth, request_id)
        statement = statement.where(CoverAssignment.cover_request_id == request_id)
    if day is not None:
        of_day = select(CoverRequest.id).where(CoverRequest.date == day)
        statement = statement.where(CoverAssignment.cover_request_id.in_(of_day))
    return await read_page(auth, statement, CoverAssignmentOut, page)


@router.get("/cover-proposals")
async def proposals(auth: Manage, page: Paging, request_id: RequestFilter = None) -> Page[CoverProposalOut]:
    statement = select(CoverProposal).order_by(CoverProposal.id)
    if request_id := (request_id or "").strip():
        await service.request_row(auth, request_id)
        statement = statement.where(CoverProposal.cover_request_id == request_id)
    return await read_page(auth, statement, CoverProposalOut, page)


@router.get("/cover-fairness-rules")
async def fairness_rules(auth: Manage, page: Paging) -> Page[CoverFairnessRuleOut]:
    statement = select(CoverFairnessRule).order_by(CoverFairnessRule.id)
    return await read_page(auth, statement, CoverFairnessRuleOut, page)


@router.get("/cover-loads")
async def cover_loads(auth: Manage, page: Paging, week_start: WeekFilter = None) -> Page[CoverLoadOut]:
    return await service.loads(auth, page, service.date_filter(week_start))
