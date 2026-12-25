"""Gradebook papers (NEX-811): a blank mark sheet, the marks of a subject, the results of a class (D238, D239).

The caller reads marks and learners at the place of the class. Remarks and rubric scores are never read.
"""

from sqlalchemy import func, select

from nexus.core.permissions import Authorized
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.models import Person
from nexus.modules.m02.service import audit
from nexus.modules.m13.models import Learner
from nexus.modules.m15.models import ClassGroup, Subject, SubjectOffering
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict
from nexus.modules.m17.service import active_staff
from nexus.modules.m20.models import Assessment, GradingScheme
from nexus.modules.m20.results import LearnerCells, bands_of, cells_of, result_of
from nexus.modules.m20.schemas import (
    PaperAssessmentOut,
    PaperCellOut,
    PaperIn,
    PaperOut,
    PaperRowOut,
    PaperSubjectOut,
    ResultOut,
)
from nexus.modules.m20.service import READ, not_found

NAMES = "m13.learner.read"
CLOSED = ("moderated", "published")
MAX_LEARNERS = 300


async def paper(auth: Authorized, data: PaperIn) -> PaperOut:
    db = auth.ctx.db
    await active_staff(auth)
    group = await db.get(ClassGroup, data.class_group_id)
    if group is None:
        raise not_found()
    for right in (READ, NAMES):
        if not await allowed_at(auth, right, group.institution_id, group.campus_id):
            raise not_found()
    subjects = (
        await db.execute(
            select(SubjectOffering, Subject.name)
            .join(Subject, Subject.id == SubjectOffering.subject_id)
            .where(SubjectOffering.class_group_id == group.id)
            .order_by(func.lower(Subject.name), SubjectOffering.id)
        )
    ).all()
    query = select(Assessment).where(Assessment.subject_offering_id.in_([row.SubjectOffering.id for row in subjects]))
    if data.kind == "blank":
        query = query.where(Assessment.id == data.assessment_id)
    else:
        query = query.where(Assessment.status != "draft")
    if data.kind == "marks":
        if data.subject_offering_id not in [row.SubjectOffering.id for row in subjects]:
            raise not_found()
        query = query.where(Assessment.subject_offering_id == data.subject_offering_id)
    assessments = list(await db.scalars(query.order_by(Assessment.due_on, Assessment.list_order)))
    if data.kind == "blank" and not assessments:
        raise not_found()
    scheme = None if data.grading_scheme_id is None else await db.get(GradingScheme, data.grading_scheme_id)
    if data.grading_scheme_id is not None and (scheme is None or scheme.institution_id != group.institution_id):
        raise invalid("gradingSchemeId", "Choose a grading scheme of the institution")
    bands = bands_of(scheme)

    used = {row.subject_offering_id for row in assessments}
    shown = [row for row in subjects if row.SubjectOffering.id in used]
    learners = await cells_of(auth, shown[0].SubjectOffering, assessments) if shown else []
    if len(learners) > MAX_LEARNERS:
        raise conflict("classGroupId", "Too much for one paper")
    shown_name = func.coalesce(Person.preferred_name, Person.legal_name).label("name")
    names = {
        row.id: row
        for row in await db.execute(
            select(Learner.id, Learner.learner_number, shown_name)
            .join(Person, Person.id == Learner.person_id)
            .where(Learner.id.in_([row.learner_id for row in learners]))
        )
    }
    weights = {row.id: row.weight_percent for row in assessments}
    by_subject = {key: {row.id: row for row in assessments if row.subject_offering_id == key} for key in used}

    def result(learner: LearnerCells, offering_id: str) -> ResultOut:
        own = by_subject[offering_id]
        return result_of({key: learner.cells[key] for key in own}, own, weights, bands)

    def cells(learner: LearnerCells) -> list[PaperCellOut]:
        found = [learner.cells[row.id] for row in assessments]
        return [PaperCellOut(state=c.state, marks=None if c.marks is None else float(c.marks)) for c in found]

    done = "printed" if data.output == "print" else "exported"
    given = {"assessmentId": data.assessment_id, "subjectOfferingId": data.subject_offering_id}
    fields = ["kind", *(key for key, value in given.items() if value is not None)]
    await audit(auth, f"m20.gradebookPaper.{done}", "classGroup", group.id, fields)
    return PaperOut(
        class_name=group.name,
        open_assessments=sum(row.status not in CLOSED for row in assessments),
        assessments=[]
        if data.kind == "result"
        else [
            PaperAssessmentOut(
                id=row.id,
                name=row.name,
                max_marks=float(row.max_marks),
                weight_percent=float(row.weight_percent),
                due_on=row.due_on,
            )
            for row in assessments
        ],
        subjects=[PaperSubjectOut(subject_offering_id=row.SubjectOffering.id, name=row.name) for row in shown],
        rows=[
            PaperRowOut(
                learner_id=row.learner_id,
                name=names[row.learner_id].name,
                learner_number=names[row.learner_id].learner_number,
                roll_number=row.roll_number,
                cells=cells(row) if data.kind == "marks" else [],
                results=[] if data.kind == "blank" else [result(row, item.SubjectOffering.id) for item in shown],
            )
            for row in learners
        ],
    )
