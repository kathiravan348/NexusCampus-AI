"""M81 changes (D278, D304): entering usage and own factors; making, approving and withdrawing carbon reports."""

from datetime import date, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select

from nexus.core.ids import new_id
from nexus.modules.m01.models import Institution
from nexus.modules.m60.service import tenant_today
from nexus.modules.m78.pages import now
from nexus.modules.m81.carbon import calculate, same, total_of
from nexus.modules.m81.jobs import one_after_another
from nexus.modules.m81.models import CATEGORY_OF, UNIT_OF, EsgFactor, EsgRecord, EsgReport, EsgReportDraft
from nexus.modules.m81.router import APPROVE, MANAGE
from nexus.modules.m81.schemas import (
    DecisionIn,
    DraftOut,
    FactorIn,
    FactorOut,
    RecordIn,
    RecordOut,
    ReportIn,
    ReportOut,
    ReportTextIn,
)
from nexus.modules.online import Writer, conflict, invalid_field, not_found, online_writer, out, own_row, parse

router = APIRouter(prefix="/api/v1", tags=["m81"])
Manager = Annotated[Writer, Depends(online_writer("M81", MANAGE), scope="function")]
Approver = Annotated[Writer, Depends(online_writer("M81", APPROVE), scope="function")]
DAY = timedelta(days=1)


async def _check_place_and_time(writer: Writer, institution_id: str | None, period_end: date) -> None:
    """An own institution, and days that are over or running. A foreign one is refused without saying whose it is."""
    if institution_id is not None:
        own = select(Institution.id).where(Institution.id == institution_id)
        if "\x00" in institution_id or await writer.auth.ctx.db.scalar(own) is None:
            raise invalid_field("institutionId")
    if period_end > await tenant_today(writer.auth):
        raise invalid_field("periodEnd")


@router.post("/esg-resource-records", status_code=201)
async def enter(writer: Manager, request: Request) -> RecordOut:
    body = parse(RecordIn, await request.body())
    await _check_place_and_time(writer, body.institution_id, body.period_end)
    twice = select(EsgRecord.id).where(
        EsgRecord.institution_id == body.institution_id,
        EsgRecord.activity == body.activity,
        EsgRecord.period_start <= body.period_end,
        EsgRecord.period_end >= body.period_start,
    )
    db = writer.auth.ctx.db
    await one_after_another(db, writer.auth.ctx.tenant.tenant_id)
    if await db.scalar(twice.limit(1)) is not None:
        raise conflict()
    row = EsgRecord(
        id=new_id("esr"),
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        category=CATEGORY_OF[body.activity],
        unit=UNIT_OF[body.activity],
        source="manual",
        recorded_by_staff_profile_id=writer.staff_id,
        created_at=now(),
        **body.model_dump(),
    )
    db.add(row)
    fields = ("institutionId", "activity", "quantity", "participantCount", "periodStart", "periodEnd")
    await writer.audit("esgResourceRecord", row.id, *fields)
    return out(RecordOut, row)


@router.delete("/esg-resource-records/{row_id}")
async def remove_entry(writer: Manager, row_id: str) -> RecordOut:
    row = await own_row(writer.auth, EsgRecord, row_id)
    if row.source == "meter":
        raise conflict()
    answer = out(RecordOut, row)
    await writer.audit("esgResourceRecord", row.id, "removed")
    await writer.auth.ctx.db.delete(row)
    return answer


@router.post("/esg-emission-factors", status_code=201)
async def add_factor(writer: Manager, request: Request) -> FactorOut:
    """It counts from a day on and ends the one before it. Only the newest is open."""
    body = parse(FactorIn, await request.body())
    db, tenant = writer.auth.ctx.db, writer.auth.ctx.tenant.tenant_id
    own = select(EsgFactor).where(EsgFactor.tenant_id == tenant, EsgFactor.activity == body.activity)
    newest = await db.scalar(own.order_by(EsgFactor.valid_from.desc()).limit(1))
    if newest is not None:
        if newest.valid_from >= body.valid_from:
            raise conflict()
        if newest.valid_to is None or newest.valid_to >= body.valid_from:
            newest.valid_to = body.valid_from - DAY
    row = EsgFactor(
        id=new_id("esf"),
        tenant_id=tenant,
        activity=body.activity,
        unit=UNIT_OF[body.activity],
        kg_co2e_per_unit=body.kg_co2e_per_unit,
        source_label=body.source_label,
        valid_from=body.valid_from,
        created_at=now(),
    )
    db.add(row)
    await writer.audit("esgEmissionFactor", row.id, "activity", "kgCo2ePerUnit", "sourceLabel", "validFrom")
    return out(FactorOut, row)


@router.delete("/esg-emission-factors/{row_id}")
async def remove_factor(writer: Manager, row_id: str) -> FactorOut:
    """Only the newest own one that no report uses; the one before it counts on. The platform's are not found here."""
    db, tenant = writer.auth.ctx.db, writer.auth.ctx.tenant.tenant_id
    row = await own_row(writer.auth, EsgFactor, row_id)
    if row.tenant_id != tenant:
        raise not_found()
    used = select(EsgReport.id).where(EsgReport.lines.contains([{"factorId": row.id}]))
    if row.valid_to is not None or await db.scalar(used.limit(1)) is not None:
        raise conflict()
    before = select(EsgFactor).where(
        EsgFactor.tenant_id == tenant, EsgFactor.activity == row.activity, EsgFactor.valid_to == row.valid_from - DAY
    )
    if (previous := await db.scalar(before)) is not None:
        previous.valid_to = None
    answer = out(FactorOut, row)
    await writer.audit("esgEmissionFactor", row.id, "removed")
    await db.delete(row)
    return answer


@router.post("/esg-carbon-reports", status_code=201)
async def make_report(writer: Manager, request: Request) -> ReportOut:
    body = parse(ReportIn, await request.body())
    await _check_place_and_time(writer, body.institution_id, body.period_end)
    db = writer.auth.ctx.db
    exists = select(EsgReport.id).where(
        EsgReport.status != "withdrawn",
        EsgReport.institution_id.is_not_distinct_from(body.institution_id),
        EsgReport.period_start == body.period_start,
        EsgReport.period_end == body.period_end,
    )
    if await db.scalar(exists) is not None:
        raise conflict()
    lines = await calculate(db, body.institution_id, body.period_start, body.period_end)
    row = EsgReport(
        id=new_id("ecr"),
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        lines=lines,
        total_kg_co2e=total_of(lines),
        status="draft",
        created_at=now(),
        **body.model_dump(),
    )
    db.add(row)
    fields = ("institutionId", "periodStart", "periodEnd", "lines", "totalKgCo2e")
    await writer.audit("esgCarbonReport", row.id, *fields)
    return out(ReportOut, row)


async def _draft(writer: Writer, row_id: str) -> EsgReport:
    report = await own_row(writer.auth, EsgReport, row_id)
    if report.status != "draft":
        raise conflict()
    return report


@router.patch("/esg-carbon-reports/{row_id}")
async def write_text(writer: Manager, request: Request, row_id: str) -> ReportOut:
    await own_row(writer.auth, EsgReport, row_id)
    body = parse(ReportTextIn, await request.body())
    report = await _draft(writer, row_id)
    report.narrative = body.narrative
    await writer.audit("esgCarbonReport", report.id, "narrative")
    return out(ReportOut, report)


@router.delete("/esg-carbon-reports/{row_id}")
async def remove_report(writer: Manager, row_id: str) -> ReportOut:
    """An unapproved report with its AI texts, so that it can be made again."""
    report = await _draft(writer, row_id)
    answer = out(ReportOut, report)
    await writer.audit("esgCarbonReport", report.id, "removed")
    await writer.auth.ctx.db.delete(report)
    return answer


@router.post("/esg-carbon-reports/{row_id}/approve")
async def approve(writer: Approver, row_id: str) -> ReportOut:
    """Calculates again: when an entry or a factor changed since, the report has to be made again."""
    report = await _draft(writer, row_id)
    current = await calculate(writer.auth.ctx.db, report.institution_id, report.period_start, report.period_end)
    if not same(current, report.lines):
        raise conflict()
    report.status, report.approved_by_staff_profile_id, report.approved_at = "approved", writer.staff_id, now()
    await writer.audit("esgCarbonReport", report.id, "status", "approvedByStaffProfileId", "approvedAt")
    return out(ReportOut, report)


@router.post("/esg-carbon-reports/{row_id}/withdraw")
async def withdraw(writer: Approver, row_id: str) -> ReportOut:
    """For good."""
    report = await own_row(writer.auth, EsgReport, row_id)
    if report.status != "approved":
        raise conflict()
    report.status = "withdrawn"
    await writer.audit("esgCarbonReport", report.id, "status")
    return out(ReportOut, report)


@router.post("/esg-report-drafts/{row_id}/decision")
async def decide(writer: Manager, request: Request, row_id: str) -> DraftOut:
    """Accepting puts the text into a report that is still a draft, and does not approve it."""
    row = await own_row(writer.auth, EsgReportDraft, row_id)
    decision = parse(DecisionIn, await request.body()).decision
    if row.decision != "pending":
        raise conflict()
    fields = ["decision", "decidedByStaffProfileId", "decidedAt"]
    if decision == "accepted":
        (await _draft(writer, row.report_id)).narrative = row.proposed_narrative
        fields.append("narrative")
    row.decision, row.decided_by_staff_profile_id, row.decided_at = decision, writer.staff_id, now()
    await writer.audit("esgReportDraft", row.id, *fields)
    return out(DraftOut, row)
