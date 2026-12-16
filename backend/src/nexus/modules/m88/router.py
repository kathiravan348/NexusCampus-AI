"""Read-only M88 statutory returns and archive routes (NEX-452, NEX-483)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import forbidden, read_page
from nexus.modules.m88 import service
from nexus.modules.m88.models import (
    ArchiveRecord,
    ArchiveRecordVersion,
    StatutoryReturnIssue,
    StatutoryReturnPack,
    StatutoryReturnRun,
)
from nexus.modules.m88.schemas import (
    ArchiveRecordOut,
    ArchiveRecordVersionOut,
    StatutoryReturnIssueOut,
    StatutoryReturnPackOut,
    StatutoryReturnRunOut,
)

router = APIRouter(prefix="/api/v1", tags=["m88"])
Entitled = Annotated[Authorized, Depends(require(None, "M88"), scope="function")]
ReturnManage = Annotated[Authorized, Depends(require(service.RETURN_MANAGE, "M88"), scope="function")]


def _archive_reader(auth: Entitled) -> Authorized:
    if not (auth.grants.has(service.ARCHIVE_READ) or auth.grants.has(service.ARCHIVE_MANAGE)):
        raise forbidden()
    return auth


ArchiveRead = Annotated[Authorized, Depends(_archive_reader)]
Paging = Annotated[PageQuery, Depends(page_query)]
PackFilter = Annotated[str | None, Query(alias="packId")]
RunFilter = Annotated[str | None, Query(alias="runId")]
RecordFilter = Annotated[str | None, Query(alias="recordId")]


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


@router.get("/archive-records")
async def archive_records(auth: ArchiveRead, page: Paging) -> Page[ArchiveRecordOut]:
    statement = select(ArchiveRecord).order_by(ArchiveRecord.id)
    return await read_page(auth, statement, ArchiveRecordOut, page)


@router.get("/archive-records/{record_id}")
async def archive_record(auth: ArchiveRead, record_id: str) -> ArchiveRecordOut:
    return ArchiveRecordOut.model_validate(await service.archive_record(auth, record_id), from_attributes=True)


@router.get("/archive-record-versions")
async def archive_record_versions(
    auth: ArchiveRead, page: Paging, record_id: RecordFilter = None
) -> Page[ArchiveRecordVersionOut]:
    statement = select(ArchiveRecordVersion).order_by(ArchiveRecordVersion.id)
    if matched := (record_id or "").strip():
        await service.archive_record(auth, matched)
        statement = statement.where(ArchiveRecordVersion.record_id == matched)
    return await read_page(auth, statement, ArchiveRecordVersionOut, page)
