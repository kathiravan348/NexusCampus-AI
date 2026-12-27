"""M48 payroll endpoints (shapes, scoping and errors as `m48.ts` / `m48-writes.ts`, NEX-442, NEX-443, NEX-466)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.models import StaffEmployment
from nexus.modules.m47.router import KEY, _body
from nexus.modules.m47.service import not_found, read_page
from nexus.modules.m48 import outputs, service, writes
from nexus.modules.m48.models import PayrollRulePack, PayRun, SalaryStructure
from nexus.modules.m48.output_schemas import (
    AnomalyFlagDecisionIn,
    BankPaymentFileOut,
    PayrollAnomalyFlagOut,
    StatutoryFilingOut,
)
from nexus.modules.m48.schemas import FileLinkOut, PayrollRulePackOut, PayRunOut, PayslipOut, SalaryStructureOut
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m48"])
Payroll = Annotated[Authorized, Depends(require(service.PAYROLL, "M48"), scope="function")]
# Payslip and filing routes accept two permissions each; the service answers 403 for anyone else.
Member = Annotated[Authorized, Depends(require(None, "M48"), scope="function")]
Run = Annotated[Authorized, Depends(require(outputs.RUN, "M48"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]
PayRunFilter = Annotated[str | None, Query(alias="payRunId")]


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
    return await read_page(auth, select(PayRun).order_by(PayRun.pay_date.desc(), PayRun.id), PayRunOut, page)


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


@router.get("/statutory-filings")
async def statutory_filings(auth: Member, page: Paging) -> Page[StatutoryFilingOut]:
    return await outputs.filing_page(auth, page)


@router.get("/bank-payment-files")
async def bank_payment_files(auth: Payroll, page: Paging, pay_run_id: PayRunFilter = None) -> Page[BankPaymentFileOut]:
    return await outputs.bank_file_page(auth, page, pay_run_id)


@router.get("/payroll-anomaly-flags")
async def anomaly_flags(
    auth: Payroll, page: Paging, cipher: Cipher, pay_run_id: PayRunFilter = None
) -> Page[PayrollAnomalyFlagOut]:
    return await outputs.flag_page(auth, page, pay_run_id, cipher)


# The body is read after the guard so malformed JSON cannot mask a disabled module or missing permission.
@router.post("/payroll-anomaly-flags/{flag_id}/decision", openapi_extra=_body(AnomalyFlagDecisionIn))
async def decide_anomaly_flag(auth: Run, flag_id: str, request: Request, cipher: Cipher) -> PayrollAnomalyFlagOut:
    key = request.headers.get(KEY)
    return await outputs.decide_flag(auth, flag_id, key, await request.body(), cipher)


@router.post("/pay-runs/{run_id}/calculate")
async def calculate_pay_run(auth: Run, run_id: str, request: Request) -> PayRunOut:
    return await writes.calculate(auth, run_id, request.headers.get(KEY))


@router.post("/pay-runs/{run_id}/approve")
async def approve_pay_run(auth: Run, run_id: str, request: Request) -> PayRunOut:
    return await writes.approve(auth, run_id, request.headers.get(KEY))


@router.post("/pay-runs/{run_id}/pay")
async def pay_pay_run(auth: Run, run_id: str, request: Request) -> PayRunOut:
    return await writes.transition(auth, run_id, request.headers.get(KEY), ("approved",), "paid")


@router.post("/pay-runs/{run_id}/cancel")
async def cancel_pay_run(auth: Run, run_id: str, request: Request) -> PayRunOut:
    return await writes.transition(auth, run_id, request.headers.get(KEY), writes.CALCULABLE, "cancelled")


@router.post("/pay-runs/{run_id}/publish-payslips")
async def publish_payslips(auth: Run, run_id: str, request: Request, page: Paging) -> Page[PayslipOut]:
    return await writes.publish_payslips(auth, run_id, request.headers.get(KEY), page)
