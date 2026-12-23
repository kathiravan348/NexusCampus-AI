"""The numbers of a carbon report (D278): usage inside the period times the factor of its first day. Only the server
calculates, and anybody can calculate it again from the entries."""

from datetime import date
from math import floor
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.modules.m81.models import CATEGORY_OF, UNIT_OF, EsgFactor, EsgRecord
from nexus.modules.online import conflict


def cents(value: float) -> float:
    """Two places, halves up: the same as the screens."""
    return floor(value * 100 + 0.5) / 100


async def factor_on(db: AsyncSession, activity: str, day: date) -> EsgFactor | None:
    """The own factor valid on `day`, or else the platform's."""
    stmt = select(EsgFactor).where(
        EsgFactor.activity == activity,
        EsgFactor.valid_from <= day,
        or_(EsgFactor.valid_to.is_(None), EsgFactor.valid_to >= day),
    )
    return await db.scalar(stmt.order_by(EsgFactor.tenant_id.is_(None), EsgFactor.valid_from.desc()).limit(1))


async def calculate(db: AsyncSession, institution_id: str | None, start: date, end: date) -> list[dict[str, Any]]:
    """Nothing to count, or a factor that is missing: 409."""
    stmt = select(EsgRecord.activity, func.sum(EsgRecord.quantity)).where(
        EsgRecord.period_start >= start, EsgRecord.period_end <= end
    )
    if institution_id is not None:
        stmt = stmt.where(EsgRecord.institution_id == institution_id)
    totals = {activity: total for activity, total in (await db.execute(stmt.group_by(EsgRecord.activity))).all()}
    if not totals:
        raise conflict()
    lines: list[dict[str, Any]] = []
    for activity in (name for name in CATEGORY_OF if name in totals):
        factor = await factor_on(db, activity, start)
        if factor is None:
            raise conflict()
        quantity = round(totals[activity], 6)  # adding up must not depend on the order of the entries
        lines.append(
            {
                "activity": activity,
                "quantity": quantity,
                "unit": UNIT_OF[activity],
                "factorId": factor.id,
                "kgCo2e": cents(quantity * factor.kg_co2e_per_unit),
            }
        )
    return lines


def total_of(lines: list[dict[str, Any]]) -> float:
    return cents(sum(line["kgCo2e"] for line in lines))


def same(one: list[dict[str, Any]], other: list[dict[str, Any]]) -> bool:
    def facts(lines: list[dict[str, Any]]) -> list[tuple[str, float, str, float]]:
        return sorted((x["activity"], float(x["quantity"]), x["factorId"], float(x["kgCo2e"])) for x in lines)

    return facts(one) == facts(other)
