"""Results of one subject of a class (D319), as `m20Results.ts`.

Weighted mean of percentages. A draft does not count. Absent counts as 0. An unmarked paper is left out and makes the
result incomplete. Work that was due before the learner joined the class, and has no mark, is left out.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from sqlalchemy import func, select

from nexus.core.permissions import Authorized
from nexus.modules.m13.models import Enrolment
from nexus.modules.m15.models import SubjectOffering
from nexus.modules.m20.models import Assessment, GradingScheme, MarkEntry
from nexus.modules.m20.schemas import GradeBand, GradingSchemeOut, ResultOut
from nexus.modules.m20.service import roster_of, stored, today

State = Literal["marked", "absent", "unmarked", "not_enrolled"]
CENT = Decimal("0.01")


@dataclass(frozen=True)
class Cell:
    state: State
    marks: Decimal | None


@dataclass(frozen=True)
class LearnerCells:
    learner_id: str
    roll_number: str | None
    #: By assessment ID; every assessment that is not a draft.
    cells: Mapping[str, Cell]


async def cells_of(
    auth: Authorized, offering: SubjectOffering, assessments: Sequence[Assessment]
) -> list[LearnerCells]:
    """The learners of the class today, each with the state of every counting assessment."""
    db = auth.ctx.db
    counting = [row for row in assessments if row.status != "draft"]
    roster = await roster_of(auth, offering.id, today())
    joined: dict[str, date] = {
        row.learner_id: row.first
        for row in await db.execute(
            select(Enrolment.learner_id, func.min(Enrolment.effective_from).label("first"))
            .where(Enrolment.class_group_id == offering.class_group_id)
            .group_by(Enrolment.learner_id)
        )
    }
    entries = {
        (row.assessment_id, row.learner_id): row
        for row in await db.scalars(select(MarkEntry).where(MarkEntry.assessment_id.in_([a.id for a in counting])))
    }

    def cell(assessment: Assessment, learner_id: str) -> Cell:
        entry = entries.get((assessment.id, learner_id))
        if entry is not None and entry.absent:
            return Cell("absent", None)
        if entry is not None and entry.marks is not None:
            return Cell("marked", entry.marks)
        early = assessment.due_on is not None and assessment.due_on < joined[learner_id]
        return Cell("not_enrolled" if early else "unmarked", None)

    return [
        LearnerCells(who.learner_id, who.roll_number, {a.id: cell(a, who.learner_id) for a in counting})
        for who in roster
    ]


def grade_of(bands: Sequence[GradeBand], percent: Decimal) -> str | None:
    """A band includes its minimum and excludes its maximum; the last one includes 100."""
    ordered = sorted(bands, key=lambda band: band.min_percent)
    found = [band.code for band in ordered if Decimal(str(band.min_percent)) <= percent]
    return found[-1] if found else None


def result_of(
    cells: Mapping[str, Cell],
    assessments: Mapping[str, Assessment],
    weights: Mapping[str, Decimal],
    bands: Sequence[GradeBand],
) -> ResultOut:
    total = weight = Decimal(0)
    incomplete = False
    for key, cell in cells.items():
        share = weights[key]
        if cell.state == "not_enrolled" or share == 0:
            continue
        if cell.state == "unmarked":
            incomplete = True
            continue
        weight += share
        total += share * (cell.marks or 0) / assessments[key].max_marks
    if weight == 0:
        return ResultOut(percent=None, grade=None, incomplete=incomplete)
    percent = (total * 100 / weight).quantize(CENT, ROUND_HALF_UP)
    return ResultOut(percent=float(percent), grade=grade_of(bands, percent), incomplete=incomplete)


def bands_of(scheme: GradingScheme | None) -> list[GradeBand]:
    return [] if scheme is None else stored(GradingSchemeOut, scheme).bands
