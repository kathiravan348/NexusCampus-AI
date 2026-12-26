"""M74 running: a result on screen, a file on request, and opening one's own file (NEX-688; D263, D264, D288)."""

from datetime import UTC, date, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from starlette.concurrency import run_in_threadpool

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized, require
from nexus.modules.m48.service import object_store
from nexus.modules.m60.service import tenant_today
from nexus.modules.m74 import engine, service
from nexus.modules.m74.files import CONTENT_TYPES
from nexus.modules.m74.models import Report, Run
from nexus.modules.m74.run_schemas import AnalysisIn, AnalysisOut, ExportIn, FileLinkOut, PreviousOut, ResultOut, RowsIn
from nexus.modules.m74.schemas import RunOut
from nexus.modules.online import Writer, not_found, online_writer, out, own_row, parse

router = APIRouter(prefix="/api/v1", tags=["m74"])
# The answer holds rows, so it is never kept: the same key again is refused (D263).
Runner = Annotated[Writer, Depends(online_writer("M74", service.RUN, once=True, in_turn=False), scope="function")]
Exporter = Annotated[Writer, Depends(online_writer("M74", service.EXPORT, in_turn=False), scope="function")]
Opener = Annotated[Authorized, Depends(require(service.EXPORT, "M74"), scope="function")]

Printer = Annotated[Writer, Depends(online_writer("M74", service.EXPORT, once=True, in_turn=False), scope="function")]

RESULT_ROWS = 500
COMPARE_DAYS = 3660
FILE_DAYS = timedelta(days=7)


@router.post("/report-definitions/{row_id}/runs", status_code=201)
async def run_report(writer: Runner, row_id: str) -> ResultOut:
    return await fresh_result(writer, row_id, False)


@router.post("/report-definitions/{row_id}/print", status_code=201)
async def print_report(writer: Printer, row_id: str, response: Response) -> ResultOut:
    if not writer.auth.grants.has(service.RUN):
        raise ApiError(403, "forbidden", "Report access required")
    response.headers["Cache-Control"] = "private, no-store"
    return await fresh_result(writer, row_id, True)


async def fresh_result(writer: Writer, row_id: str, printing: bool) -> ResultOut:
    viewer = await service.viewer_of(writer.auth)
    report = await viewer.report(row_id)
    started = datetime.now(UTC)
    result = await engine.run(writer.auth, report, viewer.datasets[report.dataset_code], RESULT_ROWS)
    run = await _recorded(writer, report, result, started, "reportPrint" if printing else "reportRun")
    return ResultOut(run=run, columns=result.columns, rows=result.rows)


async def _recorded(writer: Writer, report: Report, result: engine.Result, started: datetime, what: str) -> RunOut:
    row = Run(
        id=new_id("rrn"),
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        report_id=report.id,
        requested_by_staff_profile_id=writer.staff_id,
        status="succeeded",
        format="screen",
        row_count=result.row_count,
        started_at=started,
        finished_at=datetime.now(UTC),
        created_at=started,
    )
    writer.auth.ctx.db.add(row)
    await writer.audit(what, row.id, "reportId", "format", "rowCount")
    return out(RunOut, row)


def _wrong(path: str) -> ApiError:
    return ApiError(422, "invalid_request", "The request is not valid.", [ApiErrorDetail(path=path, message="Invalid")])


@router.post("/report-definitions/{row_id}/analysis", status_code=201)
async def analyse_report(writer: Runner, request: Request, row_id: str, response: Response) -> AnalysisOut:
    """A report with its dates put together, and beside the same length of days just before (NEX-859)."""
    viewer = await service.viewer_of(writer.auth)
    report = await viewer.report(row_id)
    body = parse(AnalysisIn, await request.body())
    dataset = viewer.datasets[report.dataset_code]
    dated = engine.DAY in report.group_by
    if body.by != "day" and not dated:
        raise _wrong("by")
    first, last = engine.limits(report)
    days = (last - first).days + 1 if first and last else 0
    too_early = first is not None and first.toordinal() <= days
    if body.compare and (not report.aggregates or too_early or not 0 < days <= COMPARE_DAYS):
        raise _wrong("compare")
    started = datetime.now(UTC)
    result = await engine.run(writer.auth, report, dataset, RESULT_ROWS, view=engine.View(body.by))
    previous = None
    if body.compare and first and last:
        before = await engine.run(writer.auth, report, dataset, RESULT_ROWS, view=engine.View(body.by, days))
        gap = timedelta(days=days)
        previous = PreviousOut(first_day=first - gap, last_day=last - gap, row_count=before.row_count, rows=before.rows)
    today = await tenant_today(writer.auth)
    starts: set[date] = set()
    if dated:
        at = [column.field for column in result.columns].index(engine.DAY)
        starts = {date.fromisoformat(str(row[at])) for row in result.rows if row[at] is not None}
    incomplete = [
        start
        for start in sorted(starts)
        if (end := engine.period_end(start, body.by)) >= today
        or (first is not None and first > start)
        or (last is not None and last < end)
    ]
    response.headers["Cache-Control"] = "private, no-store"
    return AnalysisOut(
        run=await _recorded(writer, report, result, started, "reportRun"),
        columns=result.columns,
        rows=result.rows,
        by=body.by,
        incomplete=incomplete,
        unfinished=any(field.key == engine.DAY for field in dataset.fields) and (last is None or last >= today),
        previous=previous,
    )


@router.post("/report-definitions/{row_id}/rows", status_code=201)
async def open_rows(writer: Runner, request: Request, row_id: str, response: Response) -> ResultOut:
    """The rows behind one line of a grouped report, recorded like a run."""
    viewer = await service.viewer_of(writer.auth)
    report = await viewer.report(row_id)
    body = parse(RowsIn, await request.body())
    if body.by != "day" and engine.DAY not in report.group_by:
        raise _wrong("by")
    line = {item.field: item.value for item in body.keys}
    started = datetime.now(UTC)
    result = None
    if len(line) == len(body.keys):
        dataset = viewer.datasets[report.dataset_code]
        result = await engine.rows_behind(writer.auth, report, dataset, line, body.by, RESULT_ROWS)
    if result is None:
        raise _wrong("keys")
    run = await _recorded(writer, report, result, started, "reportRows")
    response.headers["Cache-Control"] = "private, no-store"
    return ResultOut(run=run, columns=result.columns, rows=result.rows)


@router.post("/report-definitions/{row_id}/exports", status_code=201)
async def export_report(writer: Exporter, request: Request, row_id: str) -> RunOut:
    """Puts the file in the queue; the worker makes it with the rights this person has then."""
    report = await (await service.viewer_of(writer.auth)).report(row_id)
    body = parse(ExportIn, await request.body())
    row = Run(
        id=new_id("rrn"),
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        report_id=report.id,
        requested_by_staff_profile_id=writer.staff_id,
        status="queued",
        format=body.format,
        created_at=datetime.now(UTC),
    )
    writer.auth.ctx.db.add(row)
    await writer.audit("reportRun", row.id, "reportId", "format")
    return out(RunOut, row)


@router.get("/report-runs/{row_id}/file")
async def open_file(auth: Opener, request: Request, row_id: str) -> FileLinkOut:
    """A short link to one's own file, while the report is still open to this person (D264)."""
    viewer = await service.viewer_of(auth)
    row = await own_row(auth, Run, row_id)
    if row.requested_by_staff_profile_id not in viewer.staff_ids or row.status != "succeeded":
        raise not_found()
    if row.storage_key is None or row.finished_at is None:
        raise not_found()
    if datetime.now(UTC) >= row.finished_at + FILE_DAYS:
        raise not_found()
    await viewer.report(row.report_id)
    store = await run_in_threadpool(object_store, request.app.state.settings)
    name = f"report-{row.finished_at.date().isoformat()}.{row.format}"
    link = await run_in_threadpool(store.presign_fetch, row.tenant_id, row.storage_key, CONTENT_TYPES[row.format], name)
    entry = AuditInput(
        action=service.EXPORT,
        actor_kind="user",
        actor_id=auth.ctx.user_id,
        target_type="reportFile",
        target_id=row.id,
        changes=changes("opened"),
    )
    await record_audit(auth.ctx.db, auth.ctx.tenant, entry)
    return FileLinkOut(url=link.url, expires_at=link.expires_at)
