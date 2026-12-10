"""M48 pay run writes (rules and order as `m48-writes.ts`, NEX-466).

Every write needs `m48.payroll.run` and the caller's own active staff profile. Order: guard (module, permission, key
replay) → own active staff (`403`) → pay run (`404`, RLS limits the lookup to the caller's tenant) →
`Idempotency-Key` (`400`) → state (`409`). The run is locked for update. `calculate` sums the run's existing payslips;
`approve` is blocked by an open `critical` anomaly flag (a person decides flags, NEX-443). Audit rows carry field
names only; amounts never reach audit, logs or errors.
"""

from datetime import UTC, datetime

from sqlalchemy import func, select, update

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.modules.m47.service import conflict, not_found, own_active_staff, read_page, require_key
from nexus.modules.m48.models import PayRun, Payslip
from nexus.modules.m48.output_models import PayrollAnomalyFlag
from nexus.modules.m48.schemas import PayRunOut, PayslipOut

CALCULABLE = ("draft", "calculated")
PUBLISHABLE = ("approved", "paid")


async def _run(auth: Authorized, run_id: str, key: str | None) -> tuple[str, PayRun]:
    staff = await own_active_staff(auth)
    row = await auth.ctx.db.scalar(select(PayRun).where(PayRun.id == run_id).with_for_update())
    if row is None:
        raise not_found()
    require_key(key)
    return staff, row


async def _audit(auth: Authorized, action: str, row: PayRun, fields: list[str]) -> None:
    entry = AuditInput(
        action=f"m48.payRun.{action}",
        actor_kind="user",
        actor_id=auth.ctx.user_id,
        target_type="payRun",
        target_id=row.id,
        changes=changes(*fields),
    )
    await record_audit(auth.ctx.db, auth.ctx.tenant, entry)


async def _saved(auth: Authorized, row: PayRun, action: str, fields: list[str]) -> PayRunOut:
    await auth.ctx.db.flush()
    await _audit(auth, action, row, fields)
    return PayRunOut.model_validate(row, from_attributes=True)


async def calculate(auth: Authorized, run_id: str, key: str | None) -> PayRunOut:
    _, row = await _run(auth, run_id, key)
    if row.status not in CALCULABLE:
        raise conflict()
    count, gross, deductions, net = (
        await auth.ctx.db.execute(
            select(
                func.count(Payslip.id),
                func.coalesce(func.sum(Payslip.gross), 0),
                func.coalesce(func.sum(Payslip.deductions), 0),
                func.coalesce(func.sum(Payslip.net), 0),
            ).where(Payslip.pay_run_id == row.id)
        )
    ).one()
    if count == 0:
        raise conflict()
    row.status = "calculated"
    row.staff_count = int(count)
    row.gross_total = int(gross)
    row.deduction_total = int(deductions)
    row.net_total = int(net)
    row.updated_at = datetime.now(UTC)
    fields = ["status", "staffCount", "grossTotal", "deductionTotal", "netTotal"]
    return await _saved(auth, row, "calculated", fields)


async def approve(auth: Authorized, run_id: str, key: str | None) -> PayRunOut:
    staff, row = await _run(auth, run_id, key)
    if row.status != "calculated":
        raise conflict()
    critical = await auth.ctx.db.scalar(
        select(PayrollAnomalyFlag.id)
        .where(
            PayrollAnomalyFlag.pay_run_id == row.id,
            PayrollAnomalyFlag.resolution == "open",
            PayrollAnomalyFlag.severity == "critical",
        )
        .limit(1)
    )
    if critical is not None:
        raise conflict()
    now = datetime.now(UTC)
    row.status = "approved"
    row.approved_by_staff_profile_id = staff
    row.approved_at = now
    row.updated_at = now
    return await _saved(auth, row, "approved", ["status", "approvedByStaffProfileId", "approvedAt"])


async def transition(
    auth: Authorized, run_id: str, key: str | None, allowed: tuple[str, ...], status: str
) -> PayRunOut:
    _, row = await _run(auth, run_id, key)
    if row.status not in allowed:
        raise conflict()
    row.status = status
    row.updated_at = datetime.now(UTC)
    return await _saved(auth, row, status, ["status"])


async def publish_payslips(auth: Authorized, run_id: str, key: str | None, page: PageQuery) -> Page[PayslipOut]:
    _, row = await _run(auth, run_id, key)
    if row.status not in PUBLISHABLE:
        raise conflict()
    db = auth.ctx.db
    await db.execute(
        update(Payslip)
        .where(Payslip.pay_run_id == row.id, Payslip.published_at.is_(None))
        .values(published_at=datetime.now(UTC))
        .execution_options(synchronize_session=False)
    )
    await _audit(auth, "payslipsPublished", row, ["publishedAt"])
    return await read_page(
        auth, select(Payslip).where(Payslip.pay_run_id == row.id).order_by(Payslip.id), PayslipOut, page
    )
