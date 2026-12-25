"""Invoices of one plan instalment (NEX-807): preview, post and void, as `m18Billing.ts`.

The preview and the post run the same code, and the post is refused when its result is not what the preview showed.
A line's share is cut at the running share, so the instalments of a plan add up to its exact amounts.
"""

from collections.abc import Sequence
from datetime import UTC, date, datetime
from itertools import pairwise
from zoneinfo import ZoneInfo

from sqlalchemy import Integer, cast, func, or_, select, text

from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.core.validation import is_currency
from nexus.modules.m01.models import Institution
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.service import audit
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m15.models import ClassGroup
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict
from nexus.modules.m18.models import Concession, FeeHead, FeeInvoice, FeePlan
from nexus.modules.m18.schemas import (
    FeeInvoiceLine,
    FeeInvoiceOut,
    InvoicePostIn,
    InvoicePostOut,
    InvoiceRunIn,
    InvoiceRunOut,
    InvoiceRunRow,
)
from nexus.modules.m18.service import MANAGE, active_staff_id, not_found, stored
from nexus.modules.m18.setup import plan_of

WHOLE, MAX_LEARNERS = 10_000, 300


def part(amount: int, start: int, end: int, whole: int = WHOLE) -> int:
    """The part of `amount` between two points of `whole`; neighbouring parts add up without a rest."""
    return amount * end // whole - amount * start // whole


def invoice_lines(
    plan: FeePlan, heads: dict[str, FeeHead], start: int, end: int, concessions: Sequence[Concession]
) -> list[FeeInvoiceLine]:
    amounts = [part(line["amount"], start, end) for line in plan.lines]
    percent = min(WHOLE, sum(row.value for row in concessions if row.mode == "percent"))
    discounts = [amount * percent // WHOLE for amount in amounts]
    left = [amount - discount for amount, discount in zip(amounts, discounts, strict=True)]
    fixed = min(sum(left), sum(part(row.value, start, end) for row in concessions if row.mode == "fixed"))
    if fixed > 0:
        ends = [sum(left[:at]) for at in range(len(left) + 1)]
        spread = [part(fixed, a, b, ends[-1]) for a, b in pairwise(ends)]
        discounts = [discount + extra for discount, extra in zip(discounts, spread, strict=True)]
    lines = []
    for line, amount, discount in zip(plan.lines, amounts, discounts, strict=True):
        head = heads[line["feeHeadId"]]
        tax = ((amount - discount) * head.tax_rate_basis_points + WHOLE // 2) // WHOLE
        lines.append(
            FeeInvoiceLine(fee_head_id=head.id, description=head.name[:120], amount=amount, discount=discount, tax=tax)
        )
    return lines


async def _learners(auth: Authorized, data: InvoiceRunIn, plan: FeePlan, today: date) -> list[tuple[str, str]]:
    """Learners placed in the year (and program and level) of the plan, by learner number."""
    db = auth.ctx.db
    if data.class_group_id is not None:
        group = await db.get(ClassGroup, data.class_group_id)
        if group is None or group.institution_id != plan.institution_id:
            raise invalid("classGroupId", "Choose a class of the institution of the plan")
    query = (
        select(Learner.id, Learner.learner_number)
        .join(Enrolment, Enrolment.learner_id == Learner.id)
        .where(
            Learner.institution_id == plan.institution_id,
            Enrolment.academic_year_id == plan.academic_year_id,
            Enrolment.status == "active",
            or_(Enrolment.effective_to.is_(None), Enrolment.effective_to >= today),
        )
        .distinct()
        .order_by(Learner.learner_number, Learner.id)
        .limit(MAX_LEARNERS + 1)
    )
    if plan.program_id is not None:
        query = query.where(Enrolment.program_id == plan.program_id)
    if plan.year_level_id is not None:
        query = query.where(Enrolment.year_level_id == plan.year_level_id)
    if data.class_group_id is not None:
        query = query.where(Enrolment.class_group_id == data.class_group_id)
    else:
        query = query.where(Learner.id == data.learner_id)
    rows = [(row.id, row.learner_number) for row in await db.execute(query)]
    if not rows and data.learner_id is not None:
        raise invalid("learnerId", "The plan is not for this learner")
    if len(rows) > MAX_LEARNERS:
        raise conflict("classGroupId", "Too many learners for one run")
    return rows


async def _run(auth: Authorized, data: InvoiceRunIn) -> tuple[FeePlan, str, InvoiceRunOut]:
    db = auth.ctx.db
    await active_staff_id(auth)
    plan = await plan_of(auth, data.fee_plan_id)
    if plan is None:
        raise invalid("feePlanId", "Choose a fee plan of your place")
    start = 0
    for item in plan.instalments:
        end = start + int(item["sharePercentBasisPoints"])
        if item["code"].lower() == data.instalment_code.lower():
            break
        start = end
    else:
        raise invalid("instalmentCode", "Choose an instalment of the plan")
    zone = await db.scalar(select(Institution.time_zone).where(Institution.id == plan.institution_id))
    today = datetime.now(UTC).astimezone(ZoneInfo(zone or "UTC")).date()
    planned = date.fromisoformat(item["dueOn"])
    learners = await _learners(auth, data, plan, today)
    ids = [learner_id for learner_id, _ in learners]
    billed = set(
        await db.scalars(
            select(FeeInvoice.learner_id).where(
                FeeInvoice.learner_id.in_(ids),
                FeeInvoice.fee_plan_id == plan.id,
                func.lower(FeeInvoice.instalment_code) == item["code"].lower(),
                FeeInvoice.status != "void",
            )
        )
    )
    heads = {
        row.id: row
        for row in await db.scalars(select(FeeHead).where(FeeHead.id.in_([line["feeHeadId"] for line in plan.lines])))
    }
    concessions: dict[str, list[Concession]] = {}
    for concession in await db.scalars(
        select(Concession)
        .where(
            Concession.fee_plan_id == plan.id,
            Concession.learner_id.in_(ids),
            Concession.valid_from <= planned,
            or_(Concession.valid_to.is_(None), Concession.valid_to >= planned),
        )
        .order_by(Concession.id)
    ):
        concessions.setdefault(concession.learner_id, []).append(concession)
    rows = []
    for learner_id, number in learners:
        lines = invoice_lines(plan, heads, start, end, concessions.get(learner_id, []))
        total = sum(line.amount - line.discount + line.tax for line in lines)
        rows.append(
            InvoiceRunRow(
                learner_id=learner_id, learner_number=number, lines=lines, total=total, billed=learner_id in billed
            )
        )
    shown = InvoiceRunOut(currency=plan.currency, issued_on=today, due_on=max(planned, today), rows=rows)
    return plan, item["code"], shown


async def preview(auth: Authorized, data: InvoiceRunIn) -> InvoiceRunOut:
    return (await _run(auth, data))[2]


async def _next_number(auth: Authorized) -> int:
    """One number series per tenant; the lock holds until the invoices are saved."""
    db = auth.ctx.db
    await db.execute(
        text("SELECT pg_advisory_xact_lock(hashtext('m18.invoice:' || :t))"), {"t": auth.ctx.tenant.tenant_id}
    )
    highest = await db.scalar(
        select(func.max(cast(func.substring(FeeInvoice.invoice_number, r"^INV-(\d{6})$"), Integer)))
    )
    return int(highest or 0) + 1


async def post(auth: Authorized, data: InvoicePostIn) -> InvoicePostOut:
    plan, code, run = await _run(auth, data)
    rows = [row for row in run.rows if not row.billed]
    if len(rows) != data.count:
        raise conflict("count", "The learners changed after the preview")
    if sum(row.total for row in rows) != data.total:
        raise conflict("total", "The amounts changed after the preview")
    db, now, number = auth.ctx.db, datetime.now(UTC), await _next_number(auth)
    made = [
        FeeInvoice(
            id=new_id("inv"),
            tenant_id=plan.tenant_id,
            learner_id=row.learner_id,
            invoice_number=f"INV-{number + at:06d}",
            currency=run.currency,
            issued_on=run.issued_on,
            due_on=run.due_on,
            lines=[line.model_dump(by_alias=True, mode="json") for line in row.lines],
            total=row.total,
            paid=0,
            status="issued" if row.total > 0 else "paid",
            created_at=now,
            updated_at=now,
            fee_plan_id=plan.id,
            instalment_code=code,
        )
        for at, row in enumerate(rows)
    ]
    db.add_all(made)
    await db.flush()
    await audit(auth, "m18.feeInvoices.created", "feePlan", plan.id, list(data.model_dump(by_alias=True)))
    return InvoicePostOut(invoices=[stored(FeeInvoiceOut, row) for row in made])


async def opening_invoice(
    auth: Authorized, learner: Learner, *, number: str, head_code: str, currency: str, amount: int, due_on: date
) -> None:
    """What a learner still owes from the old system (NEX-809): one issued invoice with the old number."""
    db, now = auth.ctx.db, datetime.now(UTC)
    if not await allowed_at(auth, MANAGE, learner.institution_id, None):
        raise not_found()
    if not is_currency(currency):
        raise invalid("currency", "Use an ISO 4217 currency code")
    head = await db.scalar(
        select(FeeHead).where(
            FeeHead.institution_id == learner.institution_id,
            func.lower(FeeHead.code) == head_code.lower(),
            FeeHead.active.is_(True),
        )
    )
    if head is None:
        raise invalid("feeHeadCode", "Choose an active fee head of the institution")
    if await db.scalar(select(FeeInvoice.id).where(func.lower(FeeInvoice.invoice_number) == number.lower())):
        raise conflict("invoiceNumber", "This invoice number exists already")
    zone = await db.scalar(select(Institution.time_zone).where(Institution.id == learner.institution_id))
    row = FeeInvoice(
        id=new_id("inv"),
        tenant_id=learner.tenant_id,
        learner_id=learner.id,
        invoice_number=number,
        currency=currency,
        issued_on=min(due_on, now.astimezone(ZoneInfo(zone or "UTC")).date()),
        due_on=due_on,
        lines=[
            FeeInvoiceLine(
                fee_head_id=head.id, description=head.name[:120], amount=amount, discount=0, tax=0
            ).model_dump(by_alias=True, mode="json")
        ],
        total=amount,
        paid=0,
        status="issued",
        created_at=now,
        updated_at=now,
    )
    db.add(row)
    await db.flush()
    fields = ["learnerId", "invoiceNumber", "currency", "dueOn", "lines", "total"]
    await audit(auth, "m18.feeInvoice.imported", "feeInvoice", row.id, fields)


async def void(auth: Authorized, invoice_id: str) -> FeeInvoiceOut:
    db = auth.ctx.db
    await active_staff_id(auth)
    row = await db.scalar(select(FeeInvoice).where(FeeInvoice.id == invoice_id).with_for_update())
    if row is None:
        raise not_found()
    place = await db.scalar(select(Learner.institution_id).where(Learner.id == row.learner_id))
    if place is None or not await allowed_at(auth, MANAGE, place, None):
        raise not_found()
    if row.paid > 0 or row.status not in {"draft", "issued", "paid"}:
        raise conflict("status", "Only an invoice without payments can be made void")
    row.status, row.updated_at = "void", max(datetime.now(UTC), row.updated_at)
    await db.flush()
    await audit(auth, "m18.feeInvoice.voided", "feeInvoice", row.id, ["status"])
    return stored(FeeInvoiceOut, row)
