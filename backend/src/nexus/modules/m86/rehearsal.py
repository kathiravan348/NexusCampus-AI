"""What is not ready for the next year, module by module, before a dry run is confirmed (NEX-816), as `m86Rehearsal.ts`.

A check reads its module only when that is switched on and the caller holds its read right at the institution.
"""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import date
from typing import Any

from sqlalchemy import ColumnElement, and_, func, or_, select
from sqlalchemy.orm import InstrumentedAttribute

from nexus.core.entitlements import module_enabled
from nexus.core.permissions import Authorized
from nexus.core.school_day import school_day
from nexus.modules.m01.places import allowed_at
from nexus.modules.m13.models import Enrolment
from nexus.modules.m15.models import ClassGroup, SubjectOffering
from nexus.modules.m16.models import TimetableSlot
from nexus.modules.m18.models import FeeInvoice, FeePayment, FeePlan, FeeRefund
from nexus.modules.m21.models import Exam
from nexus.modules.m22.models import ReportCard
from nexus.modules.m30.models import CourseSpace
from nexus.modules.m52.models import StopAssignment
from nexus.modules.m53.models import BedAllocation
from nexus.modules.m86.models import PromotionDecision, RolloverRun
from nexus.modules.m86.schemas import CurrencyAmount, RehearsalCheckOut, RehearsalOut
from nexus.modules.m86.service import READ, conflict, run_at


@dataclass
class Found:
    count: int = 0
    classes: list[str] = field(default_factory=list)
    amounts: dict[str, int] = field(default_factory=dict)


@dataclass
class Rehearsal:
    auth: Authorized
    run: RolloverRun
    #: Classes of the next year that get learners from this run, with how many.
    targets: dict[str, ClassGroup]
    incoming: dict[str, int]
    today: date

    def learners(self, *where: ColumnElement[bool]) -> Any:
        return select(PromotionDecision.learner_id).where(PromotionDecision.run_id == self.run.id, *where)

    @property
    def leaving(self) -> Any:
        return self.learners(PromotionDecision.action.in_(("graduate", "transfer")))

    def without(self, ready: set[str]) -> Found:
        missing = [group_id for group_id in self.targets if group_id not in ready]
        return Found(len(missing), missing)


async def _placement(r: Rehearsal) -> Found:
    rows = await r.auth.ctx.db.execute(
        select(Enrolment.class_group_id, func.count())
        .join(PromotionDecision, PromotionDecision.previous_enrolment_id == Enrolment.id)
        .where(PromotionDecision.run_id == r.run.id, PromotionDecision.action == "skip")
        .group_by(Enrolment.class_group_id)
    )
    found = {group_id: number for group_id, number in rows}
    return Found(sum(found.values()), sorted(found))


async def _capacity(r: Rehearsal) -> Found:
    rows = await r.auth.ctx.db.execute(
        select(Enrolment.class_group_id, func.count())
        .where(Enrolment.class_group_id.in_(r.targets), Enrolment.status == "active")
        .group_by(Enrolment.class_group_id)
    )
    here = {group_id: number for group_id, number in rows}
    full = [
        group.id
        for group in r.targets.values()
        if group.capacity is not None and r.incoming[group.id] + here.get(group.id, 0) > group.capacity
    ]
    return Found(len(full), full)


async def _class_teacher(r: Rehearsal) -> Found:
    return r.without({group.id for group in r.targets.values() if group.homeroom_staff_profile_id is not None})


def _offerings(r: Rehearsal) -> Any:
    return and_(
        SubjectOffering.academic_year_id == r.run.to_academic_year_id, SubjectOffering.class_group_id.in_(r.targets)
    )


async def _subjects(r: Rehearsal) -> Found:
    return r.without(set(await r.auth.ctx.db.scalars(select(SubjectOffering.class_group_id).where(_offerings(r)))))


async def _teachers(r: Rehearsal) -> Found:
    rows = list(
        await r.auth.ctx.db.scalars(
            select(SubjectOffering.class_group_id).where(
                _offerings(r), func.cardinality(SubjectOffering.staff_profile_ids) == 0
            )
        )
    )
    return Found(len(rows), sorted(set(rows)))


async def _timetable(r: Rehearsal) -> Found:
    return r.without(
        set(
            await r.auth.ctx.db.scalars(
                select(SubjectOffering.class_group_id)
                .join(TimetableSlot, TimetableSlot.subject_offering_id == SubjectOffering.id)
                .where(_offerings(r))
            )
        )
    )


async def _fee_plans(r: Rehearsal) -> Found:
    plans = (
        await r.auth.ctx.db.execute(
            select(FeePlan.program_id, FeePlan.year_level_id).where(
                FeePlan.institution_id == r.run.institution_id, FeePlan.academic_year_id == r.run.to_academic_year_id
            )
        )
    ).all()
    return r.without(
        {
            group.id
            for group in r.targets.values()
            for program, level in plans
            if program in (None, group.program_id) and level in (None, group.year_level_id)
        }
    )


async def _arrears(r: Rehearsal) -> Found:
    due = (
        FeeInvoice.learner_id.in_(r.learners()),
        FeeInvoice.status.in_(("issued", "part_paid")),
        FeeInvoice.total > FeeInvoice.paid,
    )
    db = r.auth.ctx.db
    amounts = await db.execute(
        select(FeeInvoice.currency, func.sum(FeeInvoice.total - FeeInvoice.paid))
        .where(*due)
        .group_by(FeeInvoice.currency)
    )
    learners = await db.scalar(select(func.count(func.distinct(FeeInvoice.learner_id))).where(*due))
    return Found(learners or 0, amounts={currency: int(amount) for currency, amount in amounts})


async def _refunds(r: Rehearsal) -> Found:
    invoices = select(FeeInvoice.id).where(
        FeeInvoice.learner_id.in_(r.learners()), FeeInvoice.id == func.any(FeePayment.invoice_ids)
    )
    rows = await r.auth.ctx.db.execute(
        select(FeePayment.currency, func.count(), func.sum(FeeRefund.amount))
        .join(FeePayment, FeePayment.id == FeeRefund.payment_id)
        .where(FeeRefund.status.in_(("requested", "approved")), invoices.exists())
        .group_by(FeePayment.currency)
    )
    found = Found()
    for currency, number, amount in rows:
        found.count += number
        found.amounts[currency] = int(amount)
    return found


async def _count(r: Rehearsal, counted: InstrumentedAttribute[str], *where: ColumnElement[bool]) -> Found:
    return Found(await r.auth.ctx.db.scalar(select(func.count(func.distinct(counted))).where(*where)) or 0)


async def _exams(r: Rehearsal) -> Found:
    return await _count(
        r,
        Exam.id,
        Exam.institution_id == r.run.institution_id,
        Exam.academic_year_id == r.run.from_academic_year_id,
        Exam.status != "published",
    )


async def _report_cards(r: Rehearsal) -> Found:
    return await _count(
        r,
        ReportCard.id,
        ReportCard.learner_id.in_(r.learners()),
        ReportCard.academic_year_id == r.run.from_academic_year_id,
        ReportCard.status.in_(("draft", "approved")),
    )


async def _transport(r: Rehearsal) -> Found:
    return await _count(
        r,
        StopAssignment.learner_id,
        StopAssignment.learner_id.in_(r.leaving),
        or_(StopAssignment.valid_to.is_(None), StopAssignment.valid_to >= r.today),
    )


async def _hostel(r: Rehearsal) -> Found:
    return await _count(
        r, BedAllocation.learner_id, BedAllocation.learner_id.in_(r.leaving), BedAllocation.status == "active"
    )


async def _courses(r: Rehearsal) -> Found:
    return await _count(
        r,
        CourseSpace.id,
        CourseSpace.institution_id == r.run.institution_id,
        CourseSpace.academic_year_id == r.run.from_academic_year_id,
        CourseSpace.status != "archived",
    )


type Check = Callable[[Rehearsal], Awaitable[Found]]
#: Check, module, the right that its module asks for.
CHECKS: tuple[tuple[str, str, str, Check], ...] = (
    ("placement", "M86", READ, _placement),
    ("capacity", "M86", READ, _capacity),
    ("class_teacher", "M15", "m15.structure.read", _class_teacher),
    ("subjects", "M15", "m15.structure.read", _subjects),
    ("teachers", "M15", "m15.structure.read", _teachers),
    ("timetable", "M16", "m16.timetable.read", _timetable),
    ("fee_plans", "M18", "m18.fees.read", _fee_plans),
    ("arrears", "M18", "m18.fees.read", _arrears),
    ("refunds", "M18", "m18.fees.read", _refunds),
    ("exams", "M21", "m21.exams.read", _exams),
    ("report_cards", "M22", "m22.reports.read", _report_cards),
    ("transport", "M52", "m52.transport.read", _transport),
    ("hostel", "M53", "m53.hostel.read", _hostel),
    ("courses", "M30", "m30.course.read", _courses),
)


async def rehearsal(auth: Authorized, run_id: str) -> RehearsalOut:
    db = auth.ctx.db
    run = await run_at(auth, run_id, READ)
    if run.status != "dry_run_ready":
        raise conflict("status", "Only a dry run is rehearsed")
    coming = await db.execute(
        select(PromotionDecision.to_class_group_id, func.count())
        .where(PromotionDecision.run_id == run.id, PromotionDecision.to_class_group_id.is_not(None))
        .group_by(PromotionDecision.to_class_group_id)
    )
    incoming = {group_id: number for group_id, number in coming if group_id is not None}
    groups = await db.scalars(select(ClassGroup).where(ClassGroup.id.in_(incoming)).order_by(ClassGroup.name))
    state = Rehearsal(auth, run, {row.id: row for row in groups}, incoming, await school_day(db, run.institution_id))
    checks = []
    for key, module, right, check in CHECKS:
        found = Found()
        if not await module_enabled(db, run.tenant_id, module):
            outcome = "module_off"
        elif not await allowed_at(auth, right, run.institution_id, None):
            outcome = "no_access"
        else:
            found = await check(state)
            outcome = "attention" if found.count else "ok"
        checks.append(
            RehearsalCheckOut.model_validate(
                {
                    "key": key,
                    "state": outcome,
                    "count": found.count,
                    "class_group_ids": found.classes,
                    "amounts": [CurrencyAmount(currency=c, amount=a) for c, a in sorted(found.amounts.items())],
                }
            )
        )
    return RehearsalOut(checks=checks)
