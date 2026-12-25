"""What new weights do to the results of a subject (NEX-810): preview, then save what the user saw."""

from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import select

from nexus.core.permissions import Authorized
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.service import audit
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict
from nexus.modules.m17.service import active_staff
from nexus.modules.m20.models import Assessment, GradingScheme
from nexus.modules.m20.results import bands_of, cells_of, result_of
from nexus.modules.m20.schemas import WeightsIn, WeightsOut, WeightsRow, WeightsSaveIn
from nexus.modules.m20.setup import CLOSED, HEAD, _lock, forbidden, group_of


async def _compare(auth: Authorized, offering_id: str, data: WeightsIn) -> tuple[list[Assessment], WeightsOut]:
    db = auth.ctx.db
    await active_staff(auth)
    offering, group = await group_of(auth, offering_id)
    await _lock(auth, offering_id)
    rows = list(
        await db.scalars(
            select(Assessment)
            .where(Assessment.subject_offering_id == offering.id)
            .order_by(Assessment.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    )
    given = {item.assessment_id: Decimal(str(item.weight_percent)) for item in data.weights}
    if given.keys() != {row.id for row in rows}:
        raise invalid("weights", "Give the weight of every assessment of the subject once")
    scheme = None
    if data.grading_scheme_id is not None:
        scheme = await db.get(GradingScheme, data.grading_scheme_id)
        if scheme is None or scheme.institution_id != group.institution_id:
            raise invalid("gradingSchemeId", "Choose a grading scheme of the institution")
    if any(row.status in CLOSED and given[row.id] != row.weight_percent for row in rows) and not await allowed_at(
        auth, HEAD, group.institution_id, group.campus_id
    ):
        raise forbidden()
    bands, by_id = bands_of(scheme), {row.id: row for row in rows}
    old = {row.id: row.weight_percent for row in rows}
    learners = [
        WeightsRow(
            learner_id=who.learner_id,
            roll_number=who.roll_number,
            before=result_of(who.cells, by_id, old, bands),
            after=result_of(who.cells, by_id, given, bands),
        )
        for who in await cells_of(auth, offering, rows)
    ]
    return rows, WeightsOut(rows=learners, changed=sum(row.before != row.after for row in learners))


async def preview(auth: Authorized, offering_id: str, data: WeightsIn) -> WeightsOut:
    return (await _compare(auth, offering_id, data))[1]


async def save(auth: Authorized, offering_id: str, data: WeightsSaveIn) -> WeightsOut:
    rows, seen = await _compare(auth, offering_id, data)
    if seen.changed != data.changed:
        raise conflict("changed", "The results changed after the preview")
    given = {item.assessment_id: Decimal(str(item.weight_percent)) for item in data.weights}
    now = datetime.now(UTC)
    for row in rows:
        if row.weight_percent != given[row.id]:
            row.weight_percent, row.updated_at = given[row.id], now
    await auth.ctx.db.flush()
    await audit(auth, "m20.weights.updated", "subjectOffering", offering_id, ["weightPercent"])
    return seen
