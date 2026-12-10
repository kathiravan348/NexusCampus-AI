"""M48 payroll read endpoints (shapes, scoping and errors as `m48.ts`, NEX-442)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.models import StaffEmployment
from nexus.modules.m47.service import not_found, read_page
from nexus.modules.m48 import service
from nexus.modules.m48.models import PayrollRulePack, PayRun, SalaryStructure
from nexus.modules.m48.schemas import FileLinkOut, PayrollRulePackOut, PayRunOut, PayslipOut, SalaryStructureOut

router = APIRouter(prefix="/api/v1", tags=["m48"])
Payroll = Annotated[Authorized, Depends(require(service.PAYROLL, "M48"), scope="function")]
# Payslip routes accept `m48.payroll.read` or `m48.payslip.read`; the service answers 403 for anyone else.
Member = Annotated[Authorized, Depends(require(None, "M48"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]


@router.get("/payroll-rule-packs")
async def rule_packs(auth: Payroll, page: Paging) -> Page[PayrollRulePackOut]:
    statement = select(PayrollRulePack).order_by(PayrollRulePack.country_code, PayrollRulePack.version)
    return await read_page(auth, statement, PayrollRulePackOut, page)


@router.get("/salary-structures", response_model_exclude_none=True)
async def salary_structures(
    auth: Payroll, page: Paging, employment: Annotated[str | None, Query(alias="staffEmploymentId")] = None
) -> Page[SalaryStructureOut]:
    await service.exists(auth, StaffEmployment, employment)
    statement = select(SalaryStructure).order_by(SalaryStructure.id)
    if employment is not None:
        statement = statement.where(SalaryStructure.staff_employment_id == employment)
    return await read_page(auth, statement, SalaryStructureOut, page)


@router.get("/pay-runs")
async def pay_runs(auth: Payroll, page: Paging) -> Page[PayRunOut]:
    return await read_page(auth, select(PayRun).order_by(PayRun.id), PayRunOut, page)


@router.get("/pay-runs/{run_id}")
async def pay_run(auth: Payroll, run_id: str) -> PayRunOut:
    row = await auth.ctx.db.scalar(select(PayRun).where(PayRun.id == run_id))
    if row is None:
        raise not_found()
    return PayRunOut.model_validate(row, from_attributes=True)


@router.get("/payslips")
async def payslips(
    auth: Member,
    page: Paging,
    pay_run_id: Annotated[str | None, Query(alias="payRunId")] = None,
    staff: Annotated[str | None, Query(alias="staffProfileId")] = None,
) -> Page[PayslipOut]:
    return await service.payslip_page(auth, page, pay_run_id, staff)


@router.get("/payslips/{payslip_id}")
async def payslip(auth: Member, payslip_id: str) -> PayslipOut:
    return await service.payslip(auth, payslip_id)


@router.get("/payslips/{payslip_id}/file")
async def payslip_file(auth: Member, payslip_id: str, request: Request) -> FileLinkOut:
    return await service.payslip_file(auth, payslip_id, request.app.state.settings)
