"""M74 changes of reports, AI drafts and schedules (NEX-764, 777, 778; D262, D265, D266)."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select

from nexus.core.ids import new_id
from nexus.modules.m74 import service
from nexus.modules.m74.models import Dashboard, Report, Schedule
from nexus.modules.m74.schemas import (
    DraftDecisionIn,
    DraftOut,
    ReportIn,
    ReportOut,
    ScheduleIn,
    ScheduleOut,
    ScheduleStatusIn,
    SharingIn,
)
from nexus.modules.online import Writer, all_fields, conflict, invalid_field, online_writer, out, parse

router = APIRouter(prefix="/api/v1", tags=["m74"])
Manage = Annotated[Writer, Depends(online_writer("M74", service.MANAGE), scope="function")]
Schedules = Annotated[Writer, Depends(online_writer("M74", service.SCHEDULES), scope="function")]

SHAPE = ("columns", "filters", "group_by", "aggregates", "sort")


async def report_input(viewer: service.Viewer, request: Request) -> ReportIn:
    """A report made only of data open to the viewer; which field is wrong is not said (D265)."""
    body = parse(ReportIn, await request.body())
    dataset = viewer.datasets.get(body.dataset_code)
    if dataset is None or not viewer.may_query(body.dataset_code, body):
        raise invalid_field("columns")
    if not service.can_total(body.aggregates, dataset):
        raise invalid_field("aggregates")
    return body


def fill(row: Report, body: ReportIn) -> None:
    plain = body.model_dump(mode="json", by_alias=True)
    row.name, row.dataset_code = body.name, body.dataset_code
    row.columns, row.group_by = body.columns, body.group_by
    row.filters, row.aggregates, row.sort = plain["filters"], plain["aggregates"], plain["sort"]


def new_report(writer: Writer, now: datetime) -> Report:
    return Report(
        id=new_id("rpt"),
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        owner_staff_profile_id=writer.staff_id,
        visibility="private",
        shared_role_ids=[],
        created_at=now,
        updated_at=now,
    )


@router.post("/report-definitions", status_code=201)
async def add_report(writer: Manage, request: Request) -> ReportOut:
    body = await report_input(await service.viewer_of(writer.auth), request)
    row = new_report(writer, datetime.now(UTC))
    fill(row, body)
    writer.auth.ctx.db.add(row)
    await writer.audit("report", row.id, *all_fields(ReportOut))
    return out(ReportOut, row)


@router.patch("/report-definitions/{row_id}")
async def change_report(writer: Manage, request: Request, row_id: str) -> ReportOut:
    viewer = await service.viewer_of(writer.auth)
    row = await viewer.report(row_id, own=True)
    body = await report_input(viewer, request)
    if body.dataset_code != row.dataset_code:
        raise invalid_field("datasetCode")
    fill(row, body)
    row.updated_at = datetime.now(UTC)
    await writer.audit("report", row.id, *all_fields(ReportIn), "updatedAt")
    return out(ReportOut, row)


@router.delete("/report-definitions/{row_id}")
async def remove_report(writer: Manage, row_id: str) -> ReportOut:
    db = writer.auth.ctx.db
    row = await (await service.viewer_of(writer.auth)).report(row_id, own=True)
    scheduled = await db.scalar(select(Schedule.id).where(Schedule.report_id == row.id).limit(1))
    shown = await db.scalar(select(Dashboard.id).where(Dashboard.tiles.contains([{"reportId": row.id}])).limit(1))
    if scheduled is not None or shown is not None:
        raise conflict()
    answer = out(ReportOut, row)
    await db.delete(row)
    await writer.audit("report", row_id, "removed")
    return answer


async def shared_roles(writer: Writer, request: Request) -> list[str]:
    """Roles that may read reports. Which role is wrong is not said (D266)."""
    body = parse(SharingIn, await request.body())
    known = {role.id for role in (await service.audience(writer.auth)).roles}
    if not set(body.shared_role_ids) <= known:
        raise invalid_field("sharedRoleIds")
    return body.shared_role_ids


@router.post("/report-definitions/{row_id}/sharing")
async def share_report(writer: Manage, request: Request, row_id: str) -> ReportOut:
    row = await (await service.viewer_of(writer.auth)).report(row_id, own=True)
    roles = await shared_roles(writer, request)
    if not roles:
        sent = await writer.auth.ctx.db.scalars(
            select(Schedule.recipient_staff_profile_ids).where(Schedule.report_id == row.id)
        )
        if any(set(people) != {row.owner_staff_profile_id} for people in sent):
            raise conflict()  # a schedule still sends it to others
    row.shared_role_ids = roles
    row.visibility = "shared" if roles else "private"
    row.updated_at = datetime.now(UTC)
    await writer.audit("report", row.id, "visibility", "sharedRoleIds", "updatedAt")
    return out(ReportOut, row)


@router.post("/report-drafts/{row_id}/decision")
async def decide_draft(writer: Manage, request: Request, row_id: str) -> DraftOut:
    row = await (await service.viewer_of(writer.auth)).draft(row_id)
    body = parse(DraftDecisionIn, await request.body())
    if row.decision != "pending":
        raise conflict()
    now = datetime.now(UTC)
    row.decision = body.decision
    row.decided_by_staff_profile_id = writer.staff_id
    row.decided_at = now
    fields = ["decision", "decidedByStaffProfileId", "decidedAt"]
    if body.decision == "accepted" and body.name is not None:
        # Accepting saves it as this person's own private report; nothing is run (D262).
        report = new_report(writer, now)
        report.name, report.dataset_code = body.name, row.dataset_code
        for name in SHAPE:
            setattr(report, name, getattr(row, name))
        writer.auth.ctx.db.add(report)
        fields.append("report")
    await writer.audit("reportDraft", row.id, *fields)
    return service.draft_out(row)


async def schedule_input(viewer: service.Viewer, request: Request, only: str | None) -> ScheduleIn:
    """Staff of this institution only; a private report goes to its owner only (D266)."""
    body = parse(ScheduleIn, await request.body())
    report = (await viewer.reports()).get(body.report_id)
    if report is None or (only is not None and report.id != only):
        raise invalid_field("reportId")
    known = {person.id for person in (await service.audience(viewer.auth)).staff}
    if report.visibility == "private":
        known &= {report.owner_staff_profile_id}
    if not set(body.recipient_staff_profile_ids) <= known:
        raise invalid_field("recipientStaffProfileIds")
    return body


def due(row: Schedule | ScheduleIn, now: datetime) -> datetime:
    return service.next_run_at(row.frequency, row.weekday, row.day_of_month, row.time_of_day, row.time_zone, now)


@router.post("/report-schedules", status_code=201)
async def add_schedule(writer: Schedules, request: Request) -> ScheduleOut:
    body = await schedule_input(await service.viewer_of(writer.auth), request, None)
    now = datetime.now(UTC)
    row = Schedule(
        id=new_id("rsc"),
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        active=True,
        next_run_at=due(body, now),
        created_by_staff_profile_id=writer.staff_id,
        created_at=now,
        **body.model_dump(),
    )
    writer.auth.ctx.db.add(row)
    await writer.audit("reportSchedule", row.id, *all_fields(ScheduleOut))
    return out(ScheduleOut, row)


@router.patch("/report-schedules/{row_id}")
async def change_schedule(writer: Schedules, request: Request, row_id: str) -> ScheduleOut:
    viewer = await service.viewer_of(writer.auth)
    row = await viewer.schedule(row_id)
    body = await schedule_input(viewer, request, row.report_id)
    for name, value in body.model_dump().items():
        setattr(row, name, value)
    row.next_run_at = due(row, datetime.now(UTC)) if row.active else None
    await writer.audit("reportSchedule", row.id, *all_fields(ScheduleIn), "nextRunAt")
    return out(ScheduleOut, row)


@router.post("/report-schedules/{row_id}/status")
async def schedule_status(writer: Schedules, request: Request, row_id: str) -> ScheduleOut:
    row = await (await service.viewer_of(writer.auth)).schedule(row_id)
    body = parse(ScheduleStatusIn, await request.body())
    if row.active == body.active:
        raise conflict()
    row.active = body.active
    row.next_run_at = due(row, datetime.now(UTC)) if body.active else None
    await writer.audit("reportSchedule", row.id, "active", "nextRunAt")
    return out(ScheduleOut, row)


@router.delete("/report-schedules/{row_id}")
async def remove_schedule(writer: Schedules, row_id: str) -> ScheduleOut:
    row = await (await service.viewer_of(writer.auth)).schedule(row_id)
    answer = out(ScheduleOut, row)
    await writer.auth.ctx.db.delete(row)
    await writer.audit("reportSchedule", row_id, "removed")
    return answer
