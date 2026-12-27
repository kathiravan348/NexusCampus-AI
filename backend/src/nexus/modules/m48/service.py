"""M48 reads (scoping and errors as `m48.ts`, NEX-442).

Payslips: every slip with `m48.payroll.read`; with only `m48.payslip.read`, the caller's own **published** slips
(owner through `staff_employments.staff_profile_id`); anything else answers `404`. Amounts and bank digits are never
logged.
"""

from typing import Any

from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.storage import ObjectStore, S3Store
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m47.models import StaffEmployment
from nexus.modules.m47.service import forbidden, not_found, read_page
from nexus.modules.m48.models import PayRun, Payslip
from nexus.modules.m48.schemas import FileLinkOut, PayslipOut
from nexus.modules.m49.service import own_staff
from nexus.settings import Settings

PAYROLL = "m48.payroll.read"
PAYSLIP = "m48.payslip.read"


def object_store(settings: Settings) -> ObjectStore:
    return S3Store(settings)


async def exists(auth: Authorized, model: Any, row_id: str | None) -> None:
    """`404` when a filter names a row this tenant does not have (RLS limits the lookup)."""
    if row_id is not None and await auth.ctx.db.scalar(select(model.id).where(model.id == row_id)) is None:
        raise not_found()


def _readable(auth: Authorized) -> bool:
    if not (auth.grants.has(PAYROLL) or auth.grants.has(PAYSLIP)):
        raise forbidden()
    return auth.grants.has(PAYROLL)


def _owned_by(statement: Any, staff_profile_id: str) -> Any:
    owner = select(StaffEmployment.id).where(StaffEmployment.staff_profile_id == staff_profile_id)
    return statement.where(Payslip.staff_employment_id.in_(owner))


async def payslip_page(
    auth: Authorized, page: PageQuery, pay_run_id: str | None, staff_profile_id: str | None
) -> Page[PayslipOut]:
    reads_all = _readable(auth)
    await exists(auth, PayRun, pay_run_id)
    pay_date = select(PayRun.pay_date).where(PayRun.id == Payslip.pay_run_id).correlate(Payslip).scalar_subquery()
    statement = select(Payslip).order_by(pay_date.desc(), Payslip.id)
    if pay_run_id is not None:
        statement = statement.where(Payslip.pay_run_id == pay_run_id)
    if reads_all:
        if staff_profile_id is not None:
            known = await auth.ctx.db.scalar(
                select(RoleProfile.id).where(RoleProfile.id == staff_profile_id, RoleProfile.kind == "staff")
            )
            if known is None:
                raise not_found()
            statement = _owned_by(statement, staff_profile_id)
        return await read_page(auth, statement, PayslipOut, page)
    own = await own_staff(auth)
    if staff_profile_id is not None and staff_profile_id != own:
        raise not_found()
    if own is None:
        return Page.of([], 0, page)
    statement = _owned_by(statement, own).where(Payslip.published_at.is_not(None))
    return await read_page(auth, statement, PayslipOut, page)


async def _payslip_row(auth: Authorized, payslip_id: str) -> Payslip:
    reads_all = _readable(auth)
    statement = select(Payslip).where(Payslip.id == payslip_id)
    if not reads_all:
        own = await own_staff(auth)
        if own is None:
            raise not_found()
        statement = _owned_by(statement, own).where(Payslip.published_at.is_not(None))
    row = await auth.ctx.db.scalar(statement)
    if row is None:
        raise not_found()
    return row


async def payslip(auth: Authorized, payslip_id: str) -> PayslipOut:
    return PayslipOut.model_validate(await _payslip_row(auth, payslip_id), from_attributes=True)


async def payslip_file(auth: Authorized, payslip_id: str, settings: Settings) -> FileLinkOut:
    row = await _payslip_row(auth, payslip_id)
    if row.file is None or row.storage_key is None:  # no PDF stored yet
        raise not_found()
    store = await run_in_threadpool(object_store, settings)
    link = await run_in_threadpool(
        store.presign_fetch, row.tenant_id, row.storage_key, "application/pdf", f"{row.file}.pdf"
    )
    return FileLinkOut.from_link(link)
