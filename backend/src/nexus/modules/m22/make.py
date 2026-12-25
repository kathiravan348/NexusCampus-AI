"""Makes report cards from the closed marks of a class (NEX-813, D319, D322), as `m22Make.ts`."""

from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy import func, insert, select, update

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import AcademicCalendar
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.service import audit
from nexus.modules.m15.models import ClassGroup, Subject, SubjectOffering
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict
from nexus.modules.m17.service import active_staff
from nexus.modules.m20.models import Assessment, GradingScheme
from nexus.modules.m20.papers import CLOSED
from nexus.modules.m20.results import LearnerCells, bands_of, cells_of, result_of
from nexus.modules.m22.cards import lock, seal_remarks
from nexus.modules.m22.models import ReportCard
from nexus.modules.m22.schemas import (
    GradeChangeOut,
    GradeOut,
    ReportCardCheckOut,
    ReportCardCheckRow,
    ReportCardsIn,
    ReportCardsMadeOut,
    ReportCardsMakeIn,
)
from nexus.modules.m22.service import REPORTS_PUBLISH, card_view, not_found

TEMPLATE = "standard"
Line = dict[str, Any]


@dataclass(frozen=True)
class Plan:
    group: ClassGroup
    check: ReportCardCheckOut
    lines: dict[str, list[Line]]
    #: The draft or approved card, else the published one.
    current: dict[str, ReportCard]


def _changes(old: list[Line], new: list[Line]) -> list[GradeChangeOut]:
    before, after = ({line["subjectId"]: line for line in lines} for lines in (old, new))

    def grade(line: Line | None) -> GradeOut | None:
        return None if line is None else GradeOut(grade=line["grade"], marks_percent=line["marksPercent"])

    return [
        GradeChangeOut(subject_id=key, before=grade(before.get(key)), after=grade(after.get(key)))
        for key in dict.fromkeys([*after, *before])
        if before.get(key) != after.get(key)
    ]


async def _plan(auth: Authorized, data: ReportCardsIn) -> Plan:
    db = auth.ctx.db
    await active_staff(auth)
    group = await db.get(ClassGroup, data.class_group_id)
    if group is None or not await allowed_at(auth, REPORTS_PUBLISH, group.institution_id, group.campus_id):
        raise not_found()
    year = await db.get(AcademicCalendar, group.academic_year_id)
    period = next((row for row in (year.periods if year else []) if row["id"] == data.period_id), None)
    if data.period_id is not None and period is None:
        raise invalid("periodId", "Choose a term of the academic year")
    scheme = await db.get(GradingScheme, data.grading_scheme_id)
    if scheme is None or scheme.institution_id != group.institution_id:
        raise invalid("gradingSchemeId", "Choose a grading scheme of the institution")
    bands = bands_of(scheme)

    offerings = list(
        await db.scalars(
            select(SubjectOffering)
            .join(Subject, Subject.id == SubjectOffering.subject_id)
            .where(SubjectOffering.class_group_id == group.id)
            .order_by(func.lower(Subject.name), SubjectOffering.id)
        )
    )
    query = select(Assessment).where(
        Assessment.subject_offering_id.in_([row.id for row in offerings]), Assessment.status != "draft"
    )
    if period is not None:
        first, last = (date.fromisoformat(period[key]) for key in ("startsOn", "endsOn"))
        query = query.where(Assessment.due_on.between(first, last))
    assessments = list(await db.scalars(query))
    by_subject = {row.id: {a.id: a for a in assessments if a.subject_offering_id == row.id} for row in offerings}
    weights = {row.id: row.weight_percent for row in assessments}

    def lines_of(learner: LearnerCells) -> list[Line] | None:
        """Null while a paper has no mark or no grade."""
        lines: list[Line] = []
        for offering in offerings:
            own = by_subject[offering.id]
            result = result_of({key: learner.cells[key] for key in own}, own, weights, bands)
            if result.incomplete or (result.percent is not None and result.grade is None):
                return None
            if result.percent is not None:
                line = {"subjectId": offering.subject_id, "grade": result.grade, "marksPercent": result.percent}
                lines.append(line)
        return lines or None

    learners = await cells_of(auth, offerings[0], assessments) if offerings else []
    cards = await db.scalars(
        select(ReportCard)
        .where(
            ReportCard.learner_id.in_([row.learner_id for row in learners]),
            ReportCard.academic_year_id == group.academic_year_id,
            ReportCard.period_id.is_not_distinct_from(data.period_id),
            ReportCard.status.in_(["draft", "approved", "published"]),
        )
        .order_by(ReportCard.status == "published")
    )
    current: dict[str, ReportCard] = {}
    for card in cards:
        current.setdefault(card.learner_id, card)

    lines: dict[str, list[Line]] = {}
    rows = []
    for learner in learners:
        new = lines_of(learner)
        held = current.get(learner.learner_id)
        if new is None:
            rows.append(ReportCardCheckRow(learner_id=learner.learner_id, state="waiting", changes=[]))
            continue
        lines[learner.learner_id] = new
        changes = _changes(held.lines if held else [], new)
        rows.append(
            ReportCardCheckRow(
                learner_id=learner.learner_id,
                state="new"
                if held is None
                else "same"
                if not changes
                else "replace"
                if held.status == "published"
                else "update",
                changes=changes,
            )
        )
    still_open = sum(row.status not in CLOSED for row in assessments)
    return Plan(group, ReportCardCheckOut(open_assessments=still_open, rows=rows), lines, current)


async def check(auth: Authorized, data: ReportCardsIn) -> ReportCardCheckOut:
    return (await _plan(auth, data)).check


async def make(auth: Authorized, data: ReportCardsMakeIn, cipher: FieldCipher) -> ReportCardsMadeOut:
    db, now = auth.ctx.db, datetime.now(UTC)
    await lock(auth)
    plan = await _plan(auth, data)
    if plan.check.open_assessments > 0:
        raise conflict("openAssessments", "Marks are still open")
    states = {row.learner_id: row.state for row in plan.check.rows}
    chosen = list(dict.fromkeys(data.learner_ids))
    if any(states.get(learner_id) not in ("new", "update", "replace") for learner_id in chosen):
        raise conflict("learnerIds", "A learner has no new report card")
    for learner_id in chosen:
        lines, card = plan.lines[learner_id], plan.current.get(learner_id)
        remarks: dict[str, str | None] = {}
        if card is not None and card.line_remarks is not None:
            view = await card_view(card, cipher)
            remarks = {line.subject_id: line.remark for line in view.lines}
        values = {
            "class_group_id": plan.group.id,
            "lines": lines,
            "line_remarks": await seal_remarks(auth, cipher, [remarks.get(line["subjectId"]) for line in lines]),
            "status": "draft",
        }
        if card is not None and card.status != "published":
            later = func.greatest(func.now(), ReportCard.updated_at)
            await db.execute(update(ReportCard).where(ReportCard.id == card.id).values(**values, updated_at=later))
            continue
        await db.execute(
            insert(ReportCard).values(
                **values,
                id=new_id("rpc"),
                tenant_id=auth.ctx.tenant.tenant_id,
                learner_id=learner_id,
                academic_year_id=plan.group.academic_year_id,
                period_id=data.period_id,
                template_id=TEMPLATE,
                overall_remark=card.overall_remark if card else None,
                replaces_id=card.id if card else None,
                created_at=now,
                updated_at=now,
            )
        )
    await audit(auth, "m22.reportCards.made", "classGroup", plan.group.id, ["lines", "status"])
    return ReportCardsMadeOut(made=len(chosen))
