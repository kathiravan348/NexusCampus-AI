"""Decisions of a dry run by class, and what changed since (NEX-815, D324), as `m86Runs.ts`."""

from collections import Counter

from sqlalchemy import ColumnElement, and_, func, insert, or_, select, update
from sqlalchemy.orm import aliased

from nexus.core.permissions import Authorized
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m15.models import ClassGroup
from nexus.modules.m86.models import PromotionDecision, RolloverRun
from nexus.modules.m86.schemas import (
    DecisionsChangedOut,
    DecisionsChangeIn,
    RolloverClassesOut,
    RolloverClassOut,
    RolloverCounts,
    RolloverRunOut,
    RolloverTargetOut,
)
from nexus.modules.m86.service import (
    ACTIONS,
    LEAVING_STATUS,
    MANAGE,
    READ,
    audit_run,
    check_target,
    conflict,
    not_found,
    plan_decisions,
    recount,
    run_at,
    run_out,
)

GONE = "m86.promotion.placementChanged"


def _undecided(run: RolloverRun) -> ColumnElement[bool]:
    """Active enrolments of the old year in this institution whose learner has no decision."""
    decided = select(PromotionDecision.learner_id).where(PromotionDecision.run_id == run.id)
    return and_(
        Enrolment.status == "active",
        Enrolment.academic_year_id == run.from_academic_year_id,
        Enrolment.class_group_id.in_(select(ClassGroup.id).where(ClassGroup.institution_id == run.institution_id)),
        Enrolment.learner_id.not_in(decided),
    )


async def changed_since(auth: Authorized, run: RolloverRun) -> int:
    """Learners whose class changed or ended since the dry run, and learners who joined."""
    db = auth.ctx.db
    gone = await db.scalar(
        select(func.count())
        .select_from(PromotionDecision)
        .outerjoin(Enrolment, Enrolment.id == PromotionDecision.previous_enrolment_id)
        .where(
            PromotionDecision.run_id == run.id,
            PromotionDecision.action != "skip",
            or_(Enrolment.id.is_(None), Enrolment.status != "active"),
        )
    )
    joined = await db.scalar(select(func.count(func.distinct(Enrolment.learner_id))).where(_undecided(run)))
    return (gone or 0) + (joined or 0)


async def blocked_rollback(auth: Authorized, run: RolloverRun) -> int:
    """Learners whose placement or status is no longer as the run left it."""
    old, new, later = aliased(Enrolment), aliased(Enrolment), aliased(Enrolment)
    left = [
        and_(PromotionDecision.action == action, Learner.status != status) for action, status in LEAVING_STATUS.items()
    ]
    added = (
        select(later.id)
        .where(
            later.learner_id == PromotionDecision.learner_id,
            later.status == "active",
            later.id != func.coalesce(PromotionDecision.new_enrolment_id, ""),
        )
        .exists()
    )
    found = await auth.ctx.db.scalar(
        select(func.count())
        .select_from(PromotionDecision)
        .join(Learner, Learner.id == PromotionDecision.learner_id)
        .join(old, old.id == PromotionDecision.previous_enrolment_id)
        .outerjoin(new, new.id == PromotionDecision.new_enrolment_id)
        .where(
            PromotionDecision.run_id == run.id,
            PromotionDecision.action != "skip",
            or_(
                old.status != "completed",
                and_(
                    PromotionDecision.new_enrolment_id.is_not(None),
                    or_(new.id.is_(None), new.status != "active", new.effective_to.is_not(None)),
                ),
                added,
                *left,
            ),
        )
    )
    return found or 0


async def classes(auth: Authorized, run_id: str) -> RolloverClassesOut:
    db = auth.ctx.db
    run = await run_at(auth, run_id, READ)
    rows = (
        await db.execute(
            select(
                Enrolment.class_group_id, PromotionDecision.action, PromotionDecision.to_class_group_id, func.count()
            )
            .join(Enrolment, Enrolment.id == PromotionDecision.previous_enrolment_id)
            .where(PromotionDecision.run_id == run.id)
            .group_by(Enrolment.class_group_id, PromotionDecision.action, PromotionDecision.to_class_group_id)
        )
    ).all()
    counts: dict[str, Counter[str]] = {}
    incoming: Counter[str] = Counter()
    for group_id, action, target, number in rows:
        counts.setdefault(group_id, Counter())[action] += number
        if target is not None:
            incoming[target] += number
    groups = (
        await db.scalars(
            select(ClassGroup)
            .where(
                ClassGroup.institution_id == run.institution_id,
                or_(ClassGroup.id.in_(counts), ClassGroup.academic_year_id == run.to_academic_year_id),
            )
            .order_by(ClassGroup.name, ClassGroup.code, ClassGroup.id)
        )
    ).all()
    # Learners who are in the next class without this run; after confirming, its own learners do not count twice.
    own = select(PromotionDecision.new_enrolment_id).where(
        PromotionDecision.run_id == run.id, PromotionDecision.new_enrolment_id.is_not(None)
    )
    here = dict(
        (
            await db.execute(
                select(Enrolment.class_group_id, func.count())
                .where(
                    Enrolment.academic_year_id == run.to_academic_year_id,
                    Enrolment.status == "active",
                    Enrolment.id.not_in(own),
                )
                .group_by(Enrolment.class_group_id)
            )
        )
        .tuples()
        .all()
    )
    return RolloverClassesOut(
        classes=[
            RolloverClassOut(
                class_group_id=row.id,
                name=row.name,
                counts=RolloverCounts.model_validate({key: counts[row.id][key] for key in ACTIONS}),
            )
            for row in groups
            if row.id in counts
        ],
        targets=[
            RolloverTargetOut(
                class_group_id=row.id,
                name=row.name,
                incoming=incoming[row.id],
                enrolled=here.get(row.id, 0),
                capacity=row.capacity,
            )
            for row in groups
            if row.academic_year_id == run.to_academic_year_id
        ],
        changed_since=await changed_since(auth, run) if run.status == "dry_run_ready" else 0,
    )


async def change_many(auth: Authorized, staff_id: str, run_id: str, data: DecisionsChangeIn) -> DecisionsChangedOut:
    db = auth.ctx.db
    run = await run_at(auth, run_id, MANAGE, lock=True)
    if run.status != "dry_run_ready":
        raise conflict("status", "The dry run is not open for changes")
    await check_target(auth, run, data.to_class_group_id)
    ids = set(data.decision_ids)
    ours = (PromotionDecision.run_id == run.id, PromotionDecision.id.in_(ids))
    if await db.scalar(select(func.count()).select_from(PromotionDecision).where(*ours)) != len(ids):
        raise not_found()
    await db.execute(
        update(PromotionDecision)
        .where(*ours)
        .values(
            action=data.action,
            to_class_group_id=data.to_class_group_id,
            reason_key=data.reason_key,
            overridden_by_staff_profile_id=staff_id,
        )
        .execution_options(synchronize_session=False)
    )
    await recount(auth, run)
    await audit_run(auth, "m86.rolloverRun.decisionsChanged", run.id, "action", "toClassGroupId", "reasonKey")
    return DecisionsChangedOut(changed=len(ids))


async def refresh(auth: Authorized, run_id: str) -> RolloverRunOut:
    """Plans again. A decision of staff stays while the learner is in the same class."""
    db = auth.ctx.db
    run = await run_at(auth, run_id, MANAGE, lock=True)
    if run.status != "dry_run_ready":
        raise conflict("status", "The dry run is not open for changes")
    plans = {
        plan["learner_id"]: plan
        for plan in await plan_decisions(
            auth, run.id, run.institution_id, run.from_academic_year_id, run.to_academic_year_id
        )
    }
    for decision in await db.scalars(select(PromotionDecision).where(PromotionDecision.run_id == run.id)):
        plan = plans.pop(decision.learner_id, None)
        if plan is not None and (
            decision.overridden_by_staff_profile_id is not None
            and decision.previous_enrolment_id == plan["previous_enrolment_id"]
        ):
            continue
        values = {
            "action": "skip" if plan is None else plan["action"],
            "to_class_group_id": None if plan is None else plan["to_class_group_id"],
            "reason_key": GONE if plan is None else plan["reason_key"],
            "previous_enrolment_id": decision.previous_enrolment_id if plan is None else plan["previous_enrolment_id"],
            "overridden_by_staff_profile_id": None,
        }
        if all(getattr(decision, key) == value for key, value in values.items()):
            continue
        await db.execute(
            update(PromotionDecision)
            .where(PromotionDecision.id == decision.id)
            .values(**values)
            .execution_options(synchronize_session=False)
        )
    if plans:
        await db.execute(insert(PromotionDecision), list(plans.values()))
    await recount(auth, run)
    await audit_run(auth, "m86.rolloverRun.refreshed", run.id, "decisions")
    await db.refresh(run)
    return run_out(run)


async def discard(auth: Authorized, run_id: str) -> RolloverRunOut:
    db = auth.ctx.db
    run = await run_at(auth, run_id, MANAGE, lock=True)
    if run.status != "dry_run_ready":
        raise conflict("status", "Only a dry run can be discarded")
    await db.execute(
        update(RolloverRun)
        .where(RolloverRun.id == run.id)
        .values(status="discarded", updated_at=func.greatest(func.now(), RolloverRun.updated_at))
        .execution_options(synchronize_session=False)
    )
    await audit_run(auth, "m86.rolloverRun.discarded", run.id, "status")
    await db.refresh(run)
    return run_out(run)
