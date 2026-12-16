"""Read-only M88 statutory returns routes (NEX-452)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import read_page
from nexus.modules.m88 import service
from nexus.modules.m88.models import StatutoryReturnIssue, StatutoryReturnPack, StatutoryReturnRun
from nexus.modules.m88.schemas import (
    StatutoryReturnIssueOut,
    StatutoryReturnPackOut,
    StatutoryReturnRunOut,
)

router = APIRouter(prefix="/api/v1", tags=["m88"])
ReturnManage = Annotated[Authorized, Depends(require(service.RETURN_MANAGE, "M88"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
PackFilter = Annotated[str | None, Query(alias="packId")]
RunFilter = Annotated[str | None, Query(alias="runId")]


@router.get("/statutory-return-packs")
async def packs(auth: ReturnManage, page: Paging) -> Page[StatutoryReturnPackOut]:
    statement = select(StatutoryReturnPack).order_by(StatutoryReturnPack.id)
    return await read_page(auth, statement, StatutoryReturnPackOut, page)


@router.get("/statutory-return-runs")
async def runs(auth: ReturnManage, page: Paging, pack_id: PackFilter = None) -> Page[StatutoryReturnRunOut]:
    statement = select(StatutoryReturnRun).order_by(StatutoryReturnRun.id)
    if matched := (pack_id or "").strip():
        await service.pack(auth, matched)
        statement = statement.where(StatutoryReturnRun.pack_id == matched)
    return await read_page(auth, statement, StatutoryReturnRunOut, page)


@router.get("/statutory-return-runs/{run_id}")
async def run(auth: ReturnManage, run_id: str) -> StatutoryReturnRunOut:
    return StatutoryReturnRunOut.model_validate(await service.run(auth, run_id), from_attributes=True)


@router.get("/statutory-return-issues")
async def issues(auth: ReturnManage, page: Paging, run_id: RunFilter = None) -> Page[StatutoryReturnIssueOut]:
    statement = select(StatutoryReturnIssue).order_by(StatutoryReturnIssue.id)
    if matched := (run_id or "").strip():
        await service.run(auth, matched)
        statement = statement.where(StatutoryReturnIssue.run_id == matched)
    return await read_page(auth, statement, StatutoryReturnIssueOut, page)
