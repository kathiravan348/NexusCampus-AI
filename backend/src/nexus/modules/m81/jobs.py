"""Usage from the campus meters (D304). A meter counts up like the one at the door; a month is the difference between
its figures at both ends. Without a figure close to both ends there is no entry: a guess would look like a measurement.
"""

import logging
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from nexus.core.entitlements import module_enabled
from nexus.core.errors import ApiError
from nexus.core.ids import new_id
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.modules.m01.models import Institution
from nexus.modules.m16.models import Room
from nexus.modules.m80.models import IotMeter, IotReading
from nexus.modules.m81.models import CATEGORY_OF, UNIT_OF, EsgRecord
from nexus.settings import Settings

log = logging.getLogger("nexus.m81")
METERED = {
    "electricity": ("electricity", "energy_kwh"),
    "solar": ("solar_generated", "energy_kwh"),
    "water": ("mains", "water_litres"),
}
#: How far from midnight the figure at either end of the month may lie.
NEAR = timedelta(days=2)


def last_month(today: date) -> tuple[date, date]:
    end = today.replace(day=1) - timedelta(days=1)
    return end.replace(day=1), end


async def one_after_another(db: AsyncSession, tenant_id: str) -> None:
    """What people enter and what meters bring wait for each other, so that nothing counts twice."""
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(f"M81:{tenant_id}", 0))))


async def _used(db: AsyncSession, meter: IotMeter, metric: str, start: datetime, end: datetime) -> float | None:
    of_meter = select(IotReading.recorded_at, IotReading.value).where(
        IotReading.device_id == meter.device_id, IotReading.metric == metric
    )

    async def edge(at: datetime) -> tuple[datetime, float] | None:
        """The figure closest to midnight."""
        near = of_meter.where(IotReading.recorded_at.between(at - NEAR, at + NEAR))
        found = [(row.recorded_at, row.value) for row in await db.execute(near)]
        return min(found, key=lambda figure: abs(figure[0] - at), default=None)

    first, last = await edge(start), await edge(end)
    if first is None or last is None or first[0] >= last[0]:
        return None
    before = func.lag(IotReading.value).over(order_by=IotReading.recorded_at).label("before")
    steps = of_meter.add_columns(before).where(IotReading.recorded_at.between(first[0], last[0])).subquery()
    if await db.scalar(select(steps.c.value).where(steps.c.value < steps.c.before).limit(1)) is not None:
        return None  # a new meter or a wrong figure: a person has to say what was used
    return round(last[1] - first[1], 3)


async def take_month(db: AsyncSession, tenant_id: str, now: datetime) -> int:
    institutions = {row.id: row for row in await db.scalars(select(Institution))}
    if not institutions:
        return 0
    await one_after_another(db, tenant_id)
    made = 0
    for meter in (await db.scalars(select(IotMeter).order_by(IotMeter.id))).all():
        place = None
        if meter.facility_id is not None:
            place = await db.scalar(select(Room.institution_id).where(Room.id == meter.facility_id))
        elif len(institutions) == 1:
            place = next(iter(institutions))
        if place is None or meter.utility not in METERED:
            continue  # nobody said which school it belongs to
        activity, metric = METERED[meter.utility]
        zone = ZoneInfo(institutions[place].time_zone)
        start, end = last_month(now.astimezone(zone).date())
        entered = select(EsgRecord.id).where(
            EsgRecord.institution_id == place,
            EsgRecord.activity == activity,
            EsgRecord.period_start <= end,
            EsgRecord.period_end >= start,
            (EsgRecord.source != "meter") | (EsgRecord.meter_id == meter.id),
        )
        if await db.scalar(entered.limit(1)) is not None:
            continue
        begins = datetime.combine(start, datetime.min.time(), zone).astimezone(UTC)
        ends = datetime.combine(end + timedelta(days=1), datetime.min.time(), zone).astimezone(UTC)
        if now < ends + NEAR:
            continue  # a figure may still be on its way from a server without internet
        used = await _used(db, meter, metric, begins, ends)
        if used is None:
            continue
        db.add(
            EsgRecord(
                id=new_id("esr"),
                tenant_id=tenant_id,
                institution_id=place,
                facility_id=meter.facility_id,
                category=CATEGORY_OF[activity],
                activity=activity,
                unit=UNIT_OF[activity],
                quantity=used,
                source="meter",
                meter_id=meter.id,
                period_start=start,
                period_end=end,
                created_at=now,
            )
        )
        made += 1
    return made


async def take_all(sessions: async_sessionmaker[AsyncSession], settings: Settings, now: datetime) -> int:
    async with sessions() as session, session.begin():
        tenants = list((await session.execute(text("SELECT * FROM nexus_audit_tenants()"))).scalars())
    made = 0
    for tenant_id in tenants:
        try:
            async with tenant_transaction(sessions, TenantContext(tenant_id), settings, write=True) as session:
                if await module_enabled(session, tenant_id, "M81") and await module_enabled(session, tenant_id, "M80"):
                    made += await take_month(session, tenant_id, now)
        except ApiError:  # served from another region, or frozen
            log.debug("tenant skipped")
    return made
