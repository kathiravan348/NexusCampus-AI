"""Confirming and undoing a year-end run (D84, D324). Each runs in one transaction.

A decision stores what it changed, so a roll-back inside the 14-day window restores enrolments and statuses exactly.
"""

from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, insert, select, update

from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import AcademicCalendar
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m15.models import ClassGroup
from nexus.modules.m86.decisions import blocked_rollback, changed_since
from nexus.modules.m86.models import PromotionDecision, RolloverRun
from nexus.modules.m86.schemas import RolloverRunOut
from nexus.modules.m86.service import (
    LEAVING_STATUS,
    MANAGE,
    ROLLBACK_WINDOW,
    audit_run,
    conflict,
    invalid,
    run_at,
    run_out,
)


async def _hold(auth: Authorized, run: RolloverRun) -> None:
    """Locks the learners of the run and their placements, so nothing changes between the check and the write."""
    learners = select(PromotionDecision.learner_id).where(PromotionDecision.run_id == run.id)
    for model, key in ((Learner, Learner.id), (Enrolment, Enrolment.learner_id)):
        await auth.ctx.db.execute(select(model.id).where(key.in_(learners)).order_by(model.id).with_for_update())


async def confirm(auth: Authorized, run_id: str) -> RolloverRunOut:
    db = auth.ctx.db
    run = await run_at(auth, run_id, MANAGE, lock=True)
    if run.status != "dry_run_ready":
        raise conflict("status", "The dry run is not ready to confirm")
    await _hold(auth, run)
    if await changed_since(auth, run):
        raise conflict("decisions", "Learners changed since the dry run")
    to_year = await db.get(AcademicCalendar, run.to_academic_year_id)
    if to_year is None:
        raise invalid("toAcademicYearId", "Invalid academic year")
    closes_on = to_year.starts_on - timedelta(days=1)
    decisions = (await db.scalars(select(PromotionDecision).where(PromotionDecision.run_id == run.id))).all()
    for decision in decisions:
        if decision.action == "skip" or decision.previous_enrolment_id is None:
            continue
        previous = await db.get(Enrolment, decision.previous_enrolment_id)
        learner = await db.get(Learner, decision.learner_id)
        if previous is None or learner is None or previous.status != "active":
            continue  # changed since the dry run: leave it alone
        await db.execute(
            update(Enrolment)
            .where(Enrolment.id == previous.id)
            .values(status="completed", effective_to=max(closes_on, previous.effective_from))
            .execution_options(synchronize_session=False)
        )
        new_enrolment = None
        if decision.action in {"promote", "detain"} and decision.to_class_group_id is not None:
            group = await db.get(ClassGroup, decision.to_class_group_id)
            if group is not None:
                new_enrolment = new_id("enr").replace("_", "-", 1)
                await db.execute(
                    insert(Enrolment).values(
                        id=new_enrolment,
                        tenant_id=run.tenant_id,
                        learner_id=decision.learner_id,
                        academic_year_id=run.to_academic_year_id,
                        program_id=group.program_id,
                        year_level_id=group.year_level_id,
                        class_group_id=group.id,
                        roll_number=None,
                        status="active",
                        effective_from=to_year.starts_on,
                    )
                )
        leaving = LEAVING_STATUS.get(decision.action)
        if leaving is not None:
            await db.execute(
                update(Learner)
                .where(Learner.id == learner.id)
                .values(status=leaving, left_on=max(closes_on, learner.admission_date))
                .execution_options(synchronize_session=False)
            )
        await db.execute(
            update(PromotionDecision)
            .where(PromotionDecision.id == decision.id)
            .values(
                new_enrolment_id=new_enrolment,
                previous_learner_status=learner.status if leaving else None,
                previous_left_on=learner.left_on if leaving else None,
            )
            .execution_options(synchronize_session=False)
        )
    await db.execute(
        update(RolloverRun)
        .where(RolloverRun.id == run.id)
        .values(
            status="completed",
            rollback_until=datetime.now(UTC) + ROLLBACK_WINDOW,
            updated_at=func.greatest(func.now(), RolloverRun.updated_at),
        )
        .execution_options(synchronize_session=False)
    )
    await audit_run(auth, "m86.rolloverRun.confirmed", run.id, "status")
    await db.refresh(run)
    return run_out(run)


async def rollback(auth: Authorized, run_id: str) -> RolloverRunOut:
    db = auth.ctx.db
    run = await run_at(auth, run_id, MANAGE, lock=True)
    if run.status != "completed" or run.rollback_until is None or run.rollback_until <= datetime.now(UTC):
        raise conflict("rollbackUntil", "The roll-back window has closed")
    await _hold(auth, run)
    if await blocked_rollback(auth, run):
        raise conflict("learners", "Learners changed after the run")
    decisions = (await db.scalars(select(PromotionDecision).where(PromotionDecision.run_id == run.id))).all()
    for decision in decisions:
        if decision.new_enrolment_id is not None:
            await db.execute(delete(Enrolment).where(Enrolment.id == decision.new_enrolment_id))
        if decision.previous_enrolment_id is not None and decision.action != "skip":
            await db.execute(
                update(Enrolment)
                .where(Enrolment.id == decision.previous_enrolment_id, Enrolment.status == "completed")
                .values(status="active", effective_to=None)
                .execution_options(synchronize_session=False)
            )
        if decision.previous_learner_status is not None:
            await db.execute(
                update(Learner)
                .where(Learner.id == decision.learner_id)
                .values(status=decision.previous_learner_status, left_on=decision.previous_left_on)
                .execution_options(synchronize_session=False)
            )
        await db.execute(
            update(PromotionDecision)
            .where(PromotionDecision.id == decision.id)
            .values(new_enrolment_id=None, previous_learner_status=None, previous_left_on=None)
            .execution_options(synchronize_session=False)
        )
    await db.execute(
        update(RolloverRun)
        .where(RolloverRun.id == run.id)
        .values(status="rolled_back", rollback_until=None, updated_at=func.greatest(func.now(), RolloverRun.updated_at))
        .execution_options(synchronize_session=False)
    )
    await audit_run(auth, "m86.rolloverRun.rolledBack", run.id, "status")
    await db.refresh(run)
    return run_out(run)
