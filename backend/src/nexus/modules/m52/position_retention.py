"""Position visibility is measured from event time, independently of delivery time."""

from datetime import datetime, timedelta

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.modules.m52.models import TransportTrip
from nexus.modules.m52.position_models import SourceRule, VehiclePosition
from nexus.modules.m80.messages import PositionIn


async def settings(db: AsyncSession, vehicle: str) -> SourceRule:
    rule = await db.scalar(
        sa.select(SourceRule)
        .where(SourceRule.vehicle_id == vehicle, SourceRule.trip_id.is_(None))
        .order_by(SourceRule.created_at.desc(), SourceRule.id.desc())
        .limit(1)
    )
    return rule or SourceRule(vehicle_id=vehicle, main="tracker", silence=120)


def visible() -> sa.ColumnElement[bool]:
    days = (
        sa.select(SourceRule.days)
        .where(
            SourceRule.vehicle_id == VehiclePosition.vehicle_id,
            SourceRule.trip_id == VehiclePosition.trip_id,
            SourceRule.event_at == VehiclePosition.at,
        )
        .order_by(SourceRule.created_at.desc(), SourceRule.id.desc())
        .limit(1)
        .correlate(VehiclePosition)
        .scalar_subquery()
    )
    expiry = sa.func.coalesce(VehiclePosition.at + days * sa.literal(timedelta(days=1)), VehiclePosition.expires_at)
    return sa.or_(expiry.is_(None), expiry > sa.func.now())


async def active(db: AsyncSession, rule: SourceRule, trip: str, now: datetime) -> str | None:
    stmt = sa.select(VehiclePosition.source).where(
        VehiclePosition.trip_id == trip,
        VehiclePosition.vehicle_id == rule.vehicle_id,
        VehiclePosition.at >= now - timedelta(seconds=rule.silence),
        VehiclePosition.at <= now,
        visible(),
        VehiclePosition.source.in_([s for s in (rule.main, rule.backup) if s]),
    )
    return await db.scalar(
        stmt.order_by((VehiclePosition.source == rule.main).desc(), VehiclePosition.at.desc()).limit(1)
    )


async def store(
    db: AsyncSession, trip: TransportTrip, rule: SourceRule, source: str, item: PositionIn, now: datetime
) -> bool:
    if source not in (rule.main, rule.backup) or item.at > now or not trip.started_at or item.at < trip.started_at:
        return False
    if rule.id and item.at < rule.created_at:
        return False
    if source != rule.main and await active(db, rule, trip.id, item.at) == rule.main:
        return False
    expires = item.at + timedelta(days=rule.days) if rule.days else None
    if expires and expires <= now:
        return False
    stmt = insert(VehiclePosition).values(
        tenant_id=trip.tenant_id,
        trip_id=trip.id,
        vehicle_id=trip.vehicle_id,
        at=item.at,
        source=source,
        latitude=item.latitude,
        longitude=item.longitude,
        speed_kph=item.speed_kph,
        expires_at=expires,
    )
    if await db.scalar(stmt.on_conflict_do_nothing().returning(VehiclePosition.at)):
        return True
    old = await db.get(VehiclePosition, (trip.tenant_id, trip.id, trip.vehicle_id, item.at))
    return bool(
        old
        and old.source == source
        and old.latitude == item.latitude
        and old.longitude == item.longitude
        and old.speed_kph == item.speed_kph
    )
