"""Learner names of a year-end run: on the decisions and on the printed lists (NEX-816), as `m86Rehearsal.ts`."""

from collections.abc import Sequence

from sqlalchemy import func, select
from sqlalchemy.orm import aliased

from nexus.core.permissions import Authorized
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.models import Person
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m15.models import ClassGroup
from nexus.modules.m86.models import PromotionDecision, RolloverRun
from nexus.modules.m86.schemas import PromotionDecisionReadOut, RunListIn, RunListOut, RunListRow
from nexus.modules.m86.service import READ, audit_run, conflict, decision_out, not_found, run_at

NAMES = "m13.learner.read"
MOST = 2000
ON_LIST = {"promotion": ("promote", "graduate"), "detention": ("detain",)}
NAME = func.coalesce(Person.preferred_name, Person.legal_name)


async def with_names(
    auth: Authorized, run: RolloverRun, rows: Sequence[PromotionDecision]
) -> list[PromotionDecisionReadOut]:
    names: dict[str, str] = {}
    if rows and await allowed_at(auth, NAMES, run.institution_id, None):
        found = await auth.ctx.db.execute(
            select(Learner.id, NAME)
            .join(Person, Person.id == Learner.person_id)
            .where(Learner.id.in_([row.learner_id for row in rows]))
        )
        names = {learner_id: name for learner_id, name in found}
    return [
        PromotionDecisionReadOut(**decision_out(row).model_dump(), learner_name=names.get(row.learner_id))
        for row in rows
    ]


async def printed_list(auth: Authorized, run_id: str, data: RunListIn) -> RunListOut:
    db = auth.ctx.db
    run = await run_at(auth, run_id, READ)
    if not await allowed_at(auth, NAMES, run.institution_id, None):
        raise not_found()
    if run.status in {"discarded", "rolled_back", "failed"}:
        raise conflict("status", "This run is no longer used")
    old, new = aliased(ClassGroup), aliased(ClassGroup)
    query = (
        select(
            NAME.label("name"),
            Learner.learner_number,
            old.name.label("from_class"),
            new.name.label("to_class"),
            PromotionDecision.action,
        )
        .join(Learner, Learner.id == PromotionDecision.learner_id)
        .join(Person, Person.id == Learner.person_id)
        .join(Enrolment, Enrolment.id == PromotionDecision.previous_enrolment_id)
        .join(old, old.id == Enrolment.class_group_id)
        .outerjoin(new, new.id == PromotionDecision.to_class_group_id)
        .where(PromotionDecision.run_id == run.id, PromotionDecision.action.in_(ON_LIST[data.kind]))
        .order_by(old.name, old.id, NAME, Learner.learner_number)
        .limit(MOST + 1)
    )
    if data.class_group_id is not None:
        query = query.where(old.id == data.class_group_id)
    rows = (await db.execute(query)).all()
    if len(rows) > MOST:
        raise conflict("classGroupId", "Choose one class")
    await audit_run(auth, "m86.rolloverRun.listPrinted", run.id, "name", "learnerNumber", "action")
    return RunListOut(rows=[RunListRow.model_validate(row, from_attributes=True) for row in rows])
