"""Grading schemes, assessments and their steps (NEX-810), in the same order and with the same errors as
`m20Setup.ts`. The caller owns the transaction."""

from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import func, select, text

from nexus.core.errors import ApiError
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.service import audit
from nexus.modules.m15.models import ClassGroup, SubjectOffering
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict
from nexus.modules.m17.service import active_staff
from nexus.modules.m20.models import Assessment, GradingScheme, MarkEntry, Rubric
from nexus.modules.m20.schemas import AssessmentIn, AssessmentOut, AssessmentStatusIn, GradingSchemeIn, GradingSchemeOut
from nexus.modules.m20.service import ENTER, not_found, roster_of, stored, today

#: The "head right": grading schemes, and the steps to and from moderated and published.
HEAD = "m15.structure.manage"
STEPS = {
    "draft": {"open"},
    "open": {"draft", "marking"},
    "marking": {"open", "moderated"},
    "moderated": {"marking", "published"},
    "published": {"moderated"},
}
CLOSED = {"moderated", "published"}


def forbidden() -> ApiError:
    return ApiError(403, "forbidden", "You do not have permission to do this.")


async def group_of(auth: Authorized, offering_id: str) -> tuple[SubjectOffering, ClassGroup]:
    """The subject of a class, at a place where the caller enters marks; else 404."""
    offering = await auth.ctx.db.get(SubjectOffering, offering_id)
    group = None if offering is None else await auth.ctx.db.get(ClassGroup, offering.class_group_id)
    if offering is None or group is None or not await allowed_at(auth, ENTER, group.institution_id, group.campus_id):
        raise not_found()
    return offering, group


async def _lock(auth: Authorized, key: str) -> None:
    await auth.ctx.db.execute(text("SELECT pg_advisory_xact_lock(hashtext('m20.setup:' || :key))"), {"key": key})


async def save_scheme(auth: Authorized, data: GradingSchemeIn, scheme_id: str | None = None) -> GradingSchemeOut:
    db, now = auth.ctx.db, datetime.now(UTC)
    await active_staff(auth)
    row = None if scheme_id is None else await db.get(GradingScheme, scheme_id)
    if scheme_id is not None and (row is None or not await allowed_at(auth, HEAD, row.institution_id, None)):
        raise not_found()
    if row is not None and row.institution_id != data.institution_id:
        raise invalid("institutionId", "It stays in its institution")
    if not await allowed_at(auth, HEAD, data.institution_id, None):
        raise invalid("institutionId", "Institution does not belong to your place")
    await _lock(auth, data.institution_id)
    if await db.scalar(
        select(GradingScheme.id).where(
            GradingScheme.institution_id == data.institution_id,
            GradingScheme.id != (scheme_id or ""),
            func.lower(GradingScheme.name) == data.name.lower(),
        )
    ):
        raise conflict("name", "This name already exists in the institution")
    bands = [band.model_dump(by_alias=True, mode="json") for band in data.bands]
    if row is None:
        row = GradingScheme(
            id=new_id("gsc"),
            tenant_id=auth.ctx.tenant.tenant_id,
            institution_id=data.institution_id,
            name=data.name,
            kind=data.kind,
            bands=bands,
            created_at=now,
            updated_at=now,
        )
        db.add(row)
    else:
        row.name, row.kind, row.bands, row.updated_at = data.name, data.kind, bands, now
    await db.flush()
    action = "m20.gradingScheme.created" if scheme_id is None else "m20.gradingScheme.updated"
    await audit(auth, action, "gradingScheme", row.id, ["name", "kind", "bands"])
    return stored(GradingSchemeOut, row)


async def _own(auth: Authorized, assessment_id: str) -> tuple[Assessment, ClassGroup]:
    row = await auth.ctx.db.get(Assessment, assessment_id)
    if row is None:
        raise not_found()
    _, group = await group_of(auth, row.subject_offering_id)
    await _lock(auth, row.subject_offering_id)
    # Waits for marks that are being saved: they hold a share lock on this row.
    await auth.ctx.db.refresh(row, with_for_update=True)
    return row, group


async def _highest(auth: Authorized, assessment_id: str) -> tuple[int, Decimal | None]:
    row = (
        await auth.ctx.db.execute(
            select(func.count(), func.max(MarkEntry.marks)).where(MarkEntry.assessment_id == assessment_id)
        )
    ).one()
    return int(row[0]), row[1]


async def save_assessment(auth: Authorized, data: AssessmentIn, assessment_id: str | None = None) -> AssessmentOut:
    db, now = auth.ctx.db, datetime.now(UTC)
    await active_staff(auth)
    row = None
    if assessment_id is None:
        await group_of(auth, data.subject_offering_id)
        await _lock(auth, data.subject_offering_id)
    else:
        row, _ = await _own(auth, assessment_id)
        if row.subject_offering_id != data.subject_offering_id:
            raise invalid("subjectOfferingId", "It stays in its subject")
        if row.status in CLOSED:
            raise conflict("status", "The assessment is closed")
    if data.rubric_id is not None and await db.get(Rubric, data.rubric_id) is None:
        raise invalid("rubricId", "Choose a rubric")
    if await db.scalar(
        select(Assessment.id).where(
            Assessment.subject_offering_id == data.subject_offering_id,
            Assessment.id != (assessment_id or ""),
            func.lower(Assessment.name) == data.name.lower(),
        )
    ):
        raise conflict("name", "This name already exists in the subject")
    values = {
        "name": data.name,
        "kind": data.kind,
        "max_marks": Decimal(str(data.max_marks)),
        "weight_percent": Decimal(str(data.weight_percent)),
        "rubric_id": data.rubric_id,
        "due_on": data.due_on,
    }
    if row is None:
        row = Assessment(
            id=new_id("asm"),
            tenant_id=auth.ctx.tenant.tenant_id,
            subject_offering_id=data.subject_offering_id,
            status="draft",
            created_at=now,
            updated_at=now,
            **values,
        )
        db.add(row)
    else:
        count, highest = await _highest(auth, row.id)
        if count and data.rubric_id != row.rubric_id:
            raise conflict("rubricId", "Marks exist already")
        if count and values["weight_percent"] != row.weight_percent:
            raise conflict("weightPercent", "Marks exist already; change the weights of the subject")
        if highest is not None and highest > Decimal(str(data.max_marks)):
            raise conflict("maxMarks", "A learner has more marks")
        for name, value in values.items():
            setattr(row, name, value)
        row.updated_at = now
    await db.flush()
    action = "m20.assessment.created" if assessment_id is None else "m20.assessment.updated"
    await audit(auth, action, "assessment", row.id, list(data.model_dump(by_alias=True)))
    return stored(AssessmentOut, row)


async def move(auth: Authorized, assessment_id: str, data: AssessmentStatusIn) -> AssessmentOut:
    """One step forward or back."""
    db = auth.ctx.db
    await active_staff(auth)
    row, group = await _own(auth, assessment_id)
    if data.status not in STEPS[row.status]:
        raise conflict("status", "This step is not possible now")
    if {row.status, data.status} & CLOSED and not await allowed_at(auth, HEAD, group.institution_id, group.campus_id):
        raise forbidden()
    if data.status == "draft" and (await _highest(auth, row.id))[0]:
        raise conflict("marks", "Marks exist already")
    if data.status == "moderated" and row.status == "marking":
        given = set(
            await db.scalars(
                select(MarkEntry.learner_id).where(
                    MarkEntry.assessment_id == row.id, MarkEntry.absent | MarkEntry.marks.is_not(None)
                )
            )
        )
        if {who.learner_id for who in await roster_of(auth, row.subject_offering_id, today())} - given:
            raise conflict("marks", "A learner has neither a mark nor an absence")
    row.status, row.updated_at = data.status, datetime.now(UTC)
    await db.flush()
    await audit(auth, "m20.assessment.moved", "assessment", row.id, ["status"])
    return stored(AssessmentOut, row)
