"""M74 list routes. A person finds only what they may open now; the rest does not exist for them (D239)."""

from typing import Annotated, get_args

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import read_page
from nexus.modules.m74 import service
from nexus.modules.m74.models import Dashboard, Draft, Report, Run, Schedule
from nexus.modules.m74.schemas import (
    AudienceOut,
    DashboardOut,
    DatasetOut,
    Decision,
    DraftOut,
    ReportOut,
    RunOut,
    RunStatus,
    ScheduleOut,
)
from nexus.modules.online import filter_value, not_found, out, read_any

router = APIRouter(prefix="/api/v1", tags=["m74"])
Read = Annotated[Authorized, Depends(require(service.READ, "M74"), scope="function")]
Manage = Annotated[Authorized, Depends(require(service.MANAGE, "M74"), scope="function")]
Schedules = Annotated[Authorized, Depends(require(service.SCHEDULES, "M74"), scope="function")]
Sharer = Annotated[
    Authorized,
    Depends(read_any("M74", service.MANAGE, service.SCHEDULES, service.DASHBOARDS), scope="function"),
]
Paging = Annotated[PageQuery, Depends(page_query)]
ReportId = Annotated[str | None, Query(alias="reportId")]


def paged[Item](items: list[Item], page: PageQuery) -> Page[Item]:
    return Page.of(items[page.offset : page.offset + page.page_size], len(items), page)


def report_filter(reports: dict[str, Report], value: str | None) -> str | None:
    """A report filter must name a report the viewer may open: any other id is 404."""
    row_id = filter_value(value, "reportId")
    if row_id is not None and row_id not in reports:
        raise not_found()
    return row_id


@router.get("/report-datasets")
async def datasets(auth: Read, page: Paging) -> Page[DatasetOut]:
    viewer = await service.viewer_of(auth)
    return paged([service.dataset_out(row) for row in viewer.datasets.values()], page)


@router.get("/report-definitions")
async def reports(
    auth: Read, page: Paging, dataset_code: Annotated[str | None, Query(alias="datasetCode")] = None
) -> Page[ReportOut]:
    viewer = await service.viewer_of(auth)
    code = filter_value(dataset_code, "datasetCode")
    if code is not None and code not in viewer.datasets:
        raise not_found()
    rows = (await viewer.reports()).values()
    return paged([out(ReportOut, row) for row in rows if code is None or row.dataset_code == code], page)


@router.get("/report-runs")
async def runs(auth: Read, page: Paging, report_id: ReportId = None, status: str | None = None) -> Page[RunOut]:
    viewer = await service.viewer_of(auth)
    open_reports = await viewer.reports()
    report = report_filter(open_reports, report_id)
    status = filter_value(status, "status", get_args(RunStatus))
    # People see only the runs they asked for: a file holds what its requester may see (D239).
    stmt = select(Run).where(Run.requested_by_staff_profile_id.in_(viewer.staff_ids), Run.report_id.in_(open_reports))
    if not auth.grants.has(service.EXPORT):
        stmt = stmt.where(Run.format == "screen")
    if report is not None:
        stmt = stmt.where(Run.report_id == report)
    if status is not None:
        stmt = stmt.where(Run.status == status)
    return await read_page(auth, stmt.order_by(Run.created_at.desc(), Run.id), RunOut, page)


@router.get("/report-dashboards")
async def dashboards(auth: Read, page: Paging) -> Page[DashboardOut]:
    viewer = await service.viewer_of(auth)
    open_reports = set(await viewer.reports())
    stmt = select(Dashboard).where(viewer.may_open(Dashboard)).order_by(Dashboard.created_at, Dashboard.id)
    rows = await auth.ctx.db.scalars(stmt)
    return paged([service.dashboard_out(row, open_reports) for row in rows], page)


@router.get("/report-schedules")
async def schedules(auth: Schedules, page: Paging, report_id: ReportId = None) -> Page[ScheduleOut]:
    open_reports = await (await service.viewer_of(auth)).reports()
    report = report_filter(open_reports, report_id)
    stmt = select(Schedule).where(Schedule.report_id.in_(open_reports)).order_by(Schedule.created_at, Schedule.id)
    if report is not None:
        stmt = stmt.where(Schedule.report_id == report)
    return await read_page(auth, stmt, ScheduleOut, page)


@router.get("/report-drafts")
async def drafts(auth: Manage, page: Paging, decision: str | None = None) -> Page[DraftOut]:
    viewer = await service.viewer_of(auth)
    decision = filter_value(decision, "decision", get_args(Decision))
    stmt = select(Draft).where(Draft.dataset_code.in_(viewer.datasets)).order_by(Draft.created_at.desc(), Draft.id)
    if decision is not None:
        stmt = stmt.where(Draft.decision == decision)
    rows = await auth.ctx.db.scalars(stmt)
    return paged([service.draft_out(row) for row in rows if viewer.may_query(row.dataset_code, row)], page)


@router.get("/report-audience")
async def audience(auth: Sharer) -> AudienceOut:
    return await service.audience(auth)
