"""M48 filings, bank payment files and anomaly flags (reads as `m48.ts`, the decision as `m48-writes.ts`; NEX-443).

Filings: `m48.payroll.read` or `m48.filing.manage` (`403` otherwise). A flag decision is made by a person with
`m48.payroll.run` and an own active staff profile; order: guard (module, permission, key replay) → own active staff
(`403`) → flag (`404`) → `Idempotency-Key` (`400`) → body (`422`, field paths only) → still open (`409`). It never
moves the pay run. `resolution_note` is sealed under `tenant_data`, decrypted on read (`null` when unreadable) and
never written to audit, logs or errors; audit rows carry field names only.
"""

from datetime import UTC, datetime

from pydantic import ValidationError
from sqlalchemy import func, select

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m47.service import conflict, forbidden, not_found, own_active_staff, parse, read_page, require_key
from nexus.modules.m48.models import PayRun
from nexus.modules.m48.output_models import BankPaymentFile, PayrollAnomalyFlag, StatutoryFiling
from nexus.modules.m48.output_schemas import (
    AnomalyFlagDecisionIn,
    BankPaymentFileOut,
    PayrollAnomalyFlagOut,
    StatutoryFilingOut,
)
from nexus.modules.m48.service import PAYROLL, exists

FILING = "m48.filing.manage"
RUN = "m48.payroll.run"
NOTE_FIELD = "payroll_anomaly_flags.resolution_note"
INVALID_FIELD = "Invalid payroll field"


def _invalid(*paths: str) -> ApiError:
    details = [ApiErrorDetail(path=path, message=INVALID_FIELD) for path in paths]
    return ApiError(422, "invalid_request", "The request is not valid.", details)


def _checked(body: bytes) -> AnomalyFlagDecisionIn:
    """The decision body; the contract's refinement (`note` when dismissed) is reported on its own path."""
    try:
        return AnomalyFlagDecisionIn.model_validate_json(body or b"null")
    except ValidationError as exc:
        refine = [e for e in exc.errors(include_input=False) if e["type"] == "value_error" and not e["loc"]]
        if refine and len(refine) == len(exc.errors()):
            raise _invalid(*[str(e["ctx"]["error"]) for e in refine]) from None
    try:
        return parse(AnomalyFlagDecisionIn, body)
    except ApiError as exc:
        raise _invalid(*[detail.path for detail in exc.details or []]) from None


async def seal_note(cipher: FieldCipher, tenant_id: str, note: str) -> str:
    return await cipher.encrypt(key_name(tenant_id, "tenant_data"), NOTE_FIELD, note)


async def reveal(row: PayrollAnomalyFlag, cipher: FieldCipher) -> PayrollAnomalyFlagOut:
    values = {name: getattr(row, name) for name in PayrollAnomalyFlagOut.model_fields}
    if row.resolution_note is not None:
        try:
            values["resolution_note"] = await cipher.decrypt(
                key_name(row.tenant_id, "tenant_data"), NOTE_FIELD, row.resolution_note
            )
        except (FieldUnreadable, KeyDestroyed):
            values["resolution_note"] = None
    return PayrollAnomalyFlagOut.model_validate(values)


async def filing_page(auth: Authorized, page: PageQuery) -> Page[StatutoryFilingOut]:
    if not (auth.grants.has(PAYROLL) or auth.grants.has(FILING)):
        raise forbidden()
    newest = select(StatutoryFiling).order_by(StatutoryFiling.period_end.desc(), StatutoryFiling.id)
    return await read_page(auth, newest, StatutoryFilingOut, page)


async def bank_file_page(auth: Authorized, page: PageQuery, pay_run_id: str | None) -> Page[BankPaymentFileOut]:
    await exists(auth, PayRun, pay_run_id)
    statement = select(BankPaymentFile).order_by(BankPaymentFile.created_at.desc(), BankPaymentFile.id)
    if pay_run_id is not None:
        statement = statement.where(BankPaymentFile.pay_run_id == pay_run_id)
    return await read_page(auth, statement, BankPaymentFileOut, page)


async def flag_page(
    auth: Authorized, page: PageQuery, pay_run_id: str | None, cipher: FieldCipher
) -> Page[PayrollAnomalyFlagOut]:
    await exists(auth, PayRun, pay_run_id)
    statement = select(PayrollAnomalyFlag).order_by(PayrollAnomalyFlag.id)
    if pay_run_id is not None:
        statement = statement.where(PayrollAnomalyFlag.pay_run_id == pay_run_id)
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(statement.limit(page.page_size).offset(page.offset))
    return Page.of([await reveal(row, cipher) for row in rows], total, page)


async def decide_flag(
    auth: Authorized, flag_id: str, key: str | None, body: bytes, cipher: FieldCipher
) -> PayrollAnomalyFlagOut:
    staff = await own_active_staff(auth)
    db = auth.ctx.db
    row = await db.scalar(select(PayrollAnomalyFlag).where(PayrollAnomalyFlag.id == flag_id).with_for_update())
    if row is None:
        raise not_found()
    require_key(key)
    data = _checked(body)
    if row.resolution != "open":
        raise conflict()
    row.resolution = data.resolution
    row.resolved_by_staff_profile_id = staff
    row.resolved_at = datetime.now(UTC)
    row.resolution_note = None if data.note is None else await seal_note(cipher, row.tenant_id, data.note)
    await db.flush()
    fields = ["resolution", "resolvedByStaffProfileId", "resolvedAt"] + (["resolutionNote"] if data.note else [])
    entry = AuditInput(
        action="m48.payrollAnomalyFlag.decided",
        actor_kind="user",
        actor_id=auth.ctx.user_id,
        target_type="payrollAnomalyFlag",
        target_id=row.id,
        changes=changes(*fields),
    )
    await record_audit(db, auth.ctx.tenant, entry)
    return await reveal(row, cipher)
