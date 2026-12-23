"""M81 reads (D247): usage, factors, reports and AI texts. Who may only read sees approved reports only."""

from typing import Annotated, get_args

from fastapi import APIRouter, Depends, Query
from sqlalchemy import Select, select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized
from nexus.modules.m47.service import read_page
from nexus.modules.m81.models import EsgFactor, EsgRecord, EsgReport, EsgReportDraft
from nexus.modules.m81.schemas import (
    Activity,
    Category,
    Decision,
    DraftOut,
    FactorOut,
    RecordOut,
    ReportOut,
    ReportStatus,
)
from nexus.modules.online import filter_value, own_filter, read_any

READ, MANAGE, APPROVE = "m81.sustainability.read", "m81.sustainability.manage", "m81.reports.approve"
router = APIRouter(prefix="/api/v1", tags=["m81"])
Reader = Annotated[Authorized, Depends(read_any("M81", READ, MANAGE, APPROVE), scope="function")]
Editor = Annotated[Authorized, Depends(read_any("M81", MANAGE, APPROVE), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]


@router.get("/esg-resource-records")
async def records(auth: Reader, page: Paging, category: str | None = None) -> Page[RecordOut]:
    query = select(EsgRecord)
    if (wanted := filter_value(category, "category", get_args(Category))) is not None:
        query = query.where(EsgRecord.category == wanted)
    order = (EsgRecord.period_start.desc(), EsgRecord.created_at, EsgRecord.id)
    return await read_page(auth, query.order_by(*order), RecordOut, page)


@router.get("/esg-emission-factors")
async def factors(auth: Reader, page: Paging, activity: str | None = None) -> Page[FactorOut]:
    query = select(EsgFactor)
    if (wanted := filter_value(activity, "activity", get_args(Activity))) is not None:
        query = query.where(EsgFactor.activity == wanted)
    order = (EsgFactor.activity, EsgFactor.valid_from.desc(), EsgFactor.tenant_id, EsgFactor.id)
    return await read_page(auth, query.order_by(*order), FactorOut, page)


def visible_reports(auth: Authorized) -> Select[EsgReport]:
    query = select(EsgReport)
    if auth.grants.has(MANAGE) or auth.grants.has(APPROVE):
        return query
    return query.where(EsgReport.status == "approved")


@router.get("/esg-carbon-reports")
async def reports(auth: Reader, page: Paging, status: str | None = None) -> Page[ReportOut]:
    query = visible_reports(auth)
    if (wanted := filter_value(status, "status", get_args(ReportStatus))) is not None:
        query = query.where(EsgReport.status == wanted)
    order = (EsgReport.period_start.desc(), EsgReport.created_at.desc(), EsgReport.id)
    return await read_page(auth, query.order_by(*order), ReportOut, page)


@router.get("/esg-report-drafts")
async def drafts(
    auth: Editor,
    page: Paging,
    report_id: Annotated[str | None, Query(alias="reportId")] = None,
    decision: str | None = None,
) -> Page[DraftOut]:
    query = select(EsgReportDraft)
    if (report := await own_filter(auth, EsgReport, report_id, "reportId")) is not None:
        query = query.where(EsgReportDraft.report_id == report)
    if (wanted := filter_value(decision, "decision", get_args(Decision))) is not None:
        query = query.where(EsgReportDraft.decision == wanted)
    order = (EsgReportDraft.created_at.desc(), EsgReportDraft.id)
    return await read_page(auth, query.order_by(*order), DraftOut, page)
