"""Fee setup (NEX-806): heads, plans and concessions, in the same order and with the same errors as `m18Setup.ts`.

Changing a head or a plan never touches an invoice: invoices keep their own lines. The caller owns the transaction.
"""

from collections.abc import Sequence
from datetime import UTC, datetime

from sqlalchemy import func, or_, select, text

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.core.vault import key_name
from nexus.modules.m01.models import AcademicCalendar
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.service import audit
from nexus.modules.m13.models import Learner
from nexus.modules.m15.models import Program, YearLevel
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict
from nexus.modules.m18.models import Concession, FeeHead, FeeInvoice, FeePlan
from nexus.modules.m18.schemas import (
    ConcessionEndIn,
    ConcessionIn,
    ConcessionOut,
    FeeHeadIn,
    FeeHeadOut,
    FeePlanIn,
    FeePlanLine,
    FeePlanOut,
)
from nexus.modules.m18.service import MANAGE, active_staff_id, not_found, stored


async def enter(auth: Authorized, institution_id: str) -> None:
    """One fee setup write at a time per institution, so what was checked is still true when it is saved."""
    if not await allowed_at(auth, MANAGE, institution_id, None):
        raise invalid("institutionId", "Institution does not belong to your place")
    await auth.ctx.db.execute(
        text("SELECT pg_advisory_xact_lock(hashtext('m18.setup:' || :id))"), {"id": institution_id}
    )


async def _own[Row: (FeeHead, FeePlan)](auth: Authorized, model: type[Row], row_id: str, institution_id: str) -> Row:
    row = await auth.ctx.db.get(model, row_id)
    if row is None or not await allowed_at(auth, MANAGE, row.institution_id, None):
        raise not_found()
    if row.institution_id != institution_id:
        raise invalid("institutionId", "It stays in its institution")
    await enter(auth, institution_id)
    await auth.ctx.db.refresh(row)
    return row


async def save_head(auth: Authorized, data: FeeHeadIn, head_id: str | None = None) -> FeeHeadOut:
    db = auth.ctx.db
    await active_staff_id(auth)
    row = None if head_id is None else await _own(auth, FeeHead, head_id, data.institution_id)
    if row is None:
        await enter(auth, data.institution_id)
    if await db.scalar(
        select(FeeHead.id).where(
            FeeHead.institution_id == data.institution_id,
            FeeHead.id != (head_id or ""),
            func.lower(FeeHead.code) == data.code.lower(),
        )
    ):
        raise conflict("code", "This code already exists in the institution")
    fields = data.model_dump(exclude={"institution_id"})
    if row is None:
        row = FeeHead(
            id=new_id("fhd"), tenant_id=auth.ctx.tenant.tenant_id, institution_id=data.institution_id, **fields
        )
        db.add(row)
    else:
        for name, value in fields.items():
            setattr(row, name, value)
    await db.flush()
    action = "m18.feeHead.created" if head_id is None else "m18.feeHead.updated"
    await audit(auth, action, "feeHead", row.id, list(data.model_dump(by_alias=True, exclude={"institution_id"})))
    return stored(FeeHeadOut, row)


async def _check_lines(auth: Authorized, data: FeePlanIn, already: Sequence[str]) -> None:
    ids = [line.fee_head_id for line in data.lines]
    rows = await auth.ctx.db.scalars(
        select(FeeHead).where(FeeHead.id.in_(ids), FeeHead.institution_id == data.institution_id)
    )
    heads = {row.id: row.active for row in rows}
    for at, head_id in enumerate(ids):
        # A head that was switched off may stay in a plan that has it, but is not added to one.
        if head_id not in heads or not (heads[head_id] or head_id in already):
            raise invalid(f"lines.{at}.feeHeadId", "Choose an active fee head of the institution")


async def save_plan(auth: Authorized, data: FeePlanIn, plan_id: str | None = None) -> FeePlanOut:
    db, now = auth.ctx.db, datetime.now(UTC)
    await active_staff_id(auth)
    row = None if plan_id is None else await _own(auth, FeePlan, plan_id, data.institution_id)
    if row is None:
        await enter(auth, data.institution_id)
    year = await db.get(AcademicCalendar, data.academic_year_id)
    if year is None or year.institution_id != data.institution_id:
        raise invalid("academicYearId", "Choose an academic year of the institution")
    if data.program_id is not None:
        program = await db.get(Program, data.program_id)
        if program is None or program.institution_id != data.institution_id:
            raise invalid("programId", "Choose a program of the institution")
    if data.year_level_id is not None:
        level = await db.get(YearLevel, data.year_level_id)
        if level is None or level.program_id != data.program_id:
            raise invalid("yearLevelId", "Choose a year level of the program")
    await _check_lines(auth, data, [] if row is None else [line["feeHeadId"] for line in row.lines])
    if row is not None:
        total = sum(line.amount for line in data.lines)
        fixed = await db.scalar(
            select(func.max(Concession.value)).where(Concession.fee_plan_id == row.id, Concession.mode == "fixed")
        )
        if fixed is not None and data.currency != row.currency:
            raise conflict("currency", "A concession uses the currency of this plan")
        if fixed is not None and fixed > total:
            raise conflict("lines", "A concession is larger than this plan")
        billed = await db.scalars(
            select(func.lower(FeeInvoice.instalment_code)).where(
                FeeInvoice.fee_plan_id == row.id, FeeInvoice.status != "void"
            )
        )
        if not set(billed) <= {item.code.lower() for item in data.instalments}:
            raise conflict("instalments", "An instalment that has invoices stays in the plan")
    fields = data.model_dump(exclude={"institution_id", "lines", "instalments"})
    lines = [line.model_dump(by_alias=True, mode="json") for line in data.lines]
    instalments = [item.model_dump(by_alias=True, mode="json") for item in data.instalments]
    if row is None:
        row = FeePlan(
            id=new_id("fpl"),
            tenant_id=auth.ctx.tenant.tenant_id,
            institution_id=data.institution_id,
            lines=lines,
            instalments=instalments,
            created_at=now,
            updated_at=now,
            **fields,
        )
        db.add(row)
    else:
        for name, value in fields.items():
            setattr(row, name, value)
        row.lines, row.instalments, row.updated_at = lines, instalments, max(now, row.created_at)
    await db.flush()
    action = "m18.feePlan.created" if plan_id is None else "m18.feePlan.updated"
    await audit(auth, action, "feePlan", row.id, list(data.model_dump(by_alias=True, exclude={"institution_id"})))
    return stored(FeePlanOut, row)


def _shown(row: Concession, reason: str) -> ConcessionOut:
    values = {key: getattr(row, key) for key in ConcessionOut.model_fields if key != "reason"}
    return stored(ConcessionOut, {**values, "reason": reason})


async def plan_of(auth: Authorized, plan_id: str) -> FeePlan | None:
    """The plan when the caller manages fees at its institution, locked against other fee setup."""
    plan = await auth.ctx.db.get(FeePlan, plan_id)
    if plan is None or not await allowed_at(auth, MANAGE, plan.institution_id, None):
        return None
    await enter(auth, plan.institution_id)
    await auth.ctx.db.refresh(plan)
    return plan


async def add_concession(auth: Authorized, data: ConcessionIn, cipher: FieldCipher) -> ConcessionOut:
    db, tenant = auth.ctx.db, auth.ctx.tenant.tenant_id
    staff = await active_staff_id(auth)
    plan = await plan_of(auth, data.fee_plan_id)
    if plan is None:
        raise invalid("feePlanId", "Choose a fee plan of your place")
    learner = await db.get(Learner, data.learner_id)
    if learner is None or learner.institution_id != plan.institution_id:
        raise invalid("learnerId", "Choose a learner of the institution of the plan")
    if data.mode == "fixed" and data.value > sum(FeePlanLine.model_validate(line).amount for line in plan.lines):
        raise invalid("value", "The concession is larger than the plan")
    same = select(Concession.id).where(
        Concession.learner_id == learner.id,
        Concession.fee_plan_id == plan.id,
        Concession.kind == data.kind,
        or_(Concession.valid_to.is_(None), Concession.valid_to >= data.valid_from),
    )
    if data.valid_to is not None:
        same = same.where(Concession.valid_from <= data.valid_to)
    if await db.scalar(same.limit(1)):
        raise conflict("validFrom", "The learner has this concession on some of these days")
    row = Concession(
        id=new_id("con"),
        tenant_id=tenant,
        approved_by_staff_profile_id=staff,
        created_at=datetime.now(UTC),
        **{
            **data.model_dump(),
            "reason": await cipher.encrypt(key_name(tenant, "tenant_data"), "concessions.reason", data.reason),
        },
    )
    db.add(row)
    await db.flush()
    await audit(auth, "m18.concession.created", "concession", row.id, list(data.model_dump(by_alias=True)))
    return _shown(row, data.reason)


async def end_concession(
    auth: Authorized, concession_id: str, data: ConcessionEndIn, cipher: FieldCipher
) -> ConcessionOut:
    db = auth.ctx.db
    await active_staff_id(auth)
    row = await db.get(Concession, concession_id)
    if row is None or await plan_of(auth, row.fee_plan_id) is None or row.kind == "award_credit":
        raise not_found()
    await db.refresh(row)
    if data.valid_to < row.valid_from:
        raise invalid("validTo", "validTo is before validFrom")
    if row.valid_to is not None and data.valid_to > row.valid_to:
        raise conflict("validTo", "The concession ends earlier already")
    row.valid_to = data.valid_to
    await db.flush()
    await audit(auth, "m18.concession.ended", "concession", row.id, ["validTo"])
    reason = await cipher.decrypt(key_name(row.tenant_id, "tenant_data"), "concessions.reason", row.reason)
    return _shown(row, reason)
