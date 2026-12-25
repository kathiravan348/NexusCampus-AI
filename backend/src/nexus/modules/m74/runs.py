"""M74 running: a result on screen, a file on request, and opening one's own file (NEX-688; D263, D264, D288)."""

from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from starlette.concurrency import run_in_threadpool

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized, require
from nexus.modules.m48.service import object_store
from nexus.modules.m74 import engine, service
from nexus.modules.m74.files import CONTENT_TYPES
from nexus.modules.m74.models import Run
from nexus.modules.m74.run_schemas import ExportIn, FileLinkOut, ResultOut
from nexus.modules.m74.schemas import RunOut
from nexus.modules.online import Writer, not_found, online_writer, out, own_row, parse

router = APIRouter(prefix="/api/v1", tags=["m74"])
# The answer holds rows, so it is never kept: the same key again is refused (D263).
Runner = Annotated[Writer, Depends(online_writer("M74", service.RUN, once=True, in_turn=False), scope="function")]
Exporter = Annotated[Writer, Depends(online_writer("M74", service.EXPORT, in_turn=False), scope="function")]
Opener = Annotated[Authorized, Depends(require(service.EXPORT, "M74"), scope="function")]

Printer = Annotated[Writer, Depends(online_writer("M74", service.EXPORT, once=True, in_turn=False), scope="function")]

RESULT_ROWS = 500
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
    await writer.audit("reportPrint" if printing else "reportRun", row.id, "reportId", "format", "rowCount")
    return ResultOut(run=out(RunOut, row), columns=result.columns, rows=result.rows)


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
