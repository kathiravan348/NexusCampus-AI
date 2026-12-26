"""Takes in what a device said (D303): figures, door events and the places of a bus. One bad entry never stops the rest.

Door events follow the gate rules of M60: added only, sent twice is kept once, no time in the future, a subject that
exists. A door that opened for a child releases nobody: an out-pass and the gate log change only by a person's hand.
"""

from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.ids import new_id
from nexus.core.schemas import Contract
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m52 import position_retention as policy
from nexus.modules.m52.models import TransportTrip, Vehicle
from nexus.modules.m56.models import CampusCard
from nexus.modules.m60.models import VisitorPass
from nexus.modules.m80 import retention
from nexus.modules.m80.messages import EventIn, PositionIn, ReadingIn
from nexus.modules.m80.models import IotAccessEvent, IotDevice, IotMeter, IotReading

AHEAD = timedelta(minutes=5)
OLDEST = timedelta(days=31)
METRICS = {
    "environment_sensor": {"temperature_c", "humidity_percent", "co2_ppm"},
    "occupancy_counter": {"occupancy_count"},
    "electricity": {"energy_kwh"},
    "solar": {"energy_kwh"},
    "water": {"water_litres"},
}


class Refused(Contract):
    """Sending it again does not help: `kind`, its number in the message, and why."""

    kind: str
    index: int
    reason: str


def in_time(at: datetime, now: datetime) -> bool:
    return now - OLDEST <= at <= now + AHEAD


async def readings(db: AsyncSession, device: IotDevice, items: Sequence[ReadingIn], now: datetime) -> list[Refused]:
    if not items:
        return []
    meter = await db.scalar(select(IotMeter).where(IotMeter.device_id == device.id))
    allowed = METRICS.get(meter.utility if meter else device.kind, set())
    bad: list[Refused] = []
    newest: datetime | None = None
    for index, item in enumerate(items):
        value, metric = item.value, item.metric
        sound = (
            (value >= 0 or metric == "temperature_c")
            and (value <= 100 or metric != "humidity_percent")
            and (value.is_integer() or metric != "occupancy_count")
        )
        reason = "metric" if metric not in allowed else "value" if not sound else ""
        if not reason and not in_time(item.recorded_at, now):
            reason = "time"
        if reason:
            bad.append(Refused(kind="reading", index=index, reason=reason))
            continue
        at = min(item.recorded_at, now)
        row = {"id": new_id("ior"), "tenant_id": device.tenant_id, "device_id": device.id, "metric": metric}
        await db.execute(
            insert(IotReading).values(**row, value=value, recorded_at=at, received_at=now).on_conflict_do_nothing()
        )
        newest = max(newest or at, at)
    if meter is not None and newest is not None:
        later = (IotMeter.last_reading_at.is_(None)) | (IotMeter.last_reading_at < newest)
        await db.execute(update(IotMeter).where(IotMeter.id == meter.id, later).values(last_reading_at=newest))
    return bad


async def _subject(db: AsyncSession, item: EventIn) -> tuple[str | None, str]:
    """The subject's id, and why the entry is refused if it is."""
    if item.card_id is not None:
        card = await db.scalar(select(CampusCard).where(CampusCard.id == item.card_id))
        if card is None:
            return None, "" if item.denied_reason == "unknown_card" else "card"
        return card.holder_ref_id, "" if card.holder_kind == item.subject_kind else "subject"
    if item.subject_id is None:
        return None, "" if item.outcome == "denied" or item.subject_kind == "visitor" else "subject"
    stmt: Any
    if item.subject_kind == "visitor":
        stmt = select(VisitorPass.id).where(VisitorPass.id == item.subject_id)
    elif item.subject_kind == "vehicle":
        stmt = select(Vehicle.id).where(Vehicle.id == item.subject_id)
    else:
        stmt = select(RoleProfile.id).where(RoleProfile.id == item.subject_id, RoleProfile.kind == item.subject_kind)
    return item.subject_id, "" if await db.scalar(stmt) is not None else "subject"


async def events(db: AsyncSession, device: IotDevice, items: Sequence[EventIn], now: datetime) -> list[Refused]:
    bad: list[Refused] = []
    days = await retention.current(db) if items else None
    for index, item in enumerate(items):
        subject, reason = await _subject(db, item)
        if device.kind != "access_reader":
            reason = "kind"
        elif not in_time(item.occurred_at, now):
            reason = "time"
        if not reason:
            values = {
                "device_id": device.id,
                "client_id": item.client_id,
                "direction": item.direction,
                "subject_kind": item.subject_kind,
                "subject_id": subject,
                "credential": item.credential,
                "outcome": item.outcome,
                "denied_reason": item.denied_reason,
                "recorded_offline": item.offline,
            }
            row = insert(IotAccessEvent).values(
                id=new_id("ioe"),
                tenant_id=device.tenant_id,
                expires_at=min(item.occurred_at, now) + timedelta(days=days) if days else None,
                occurred_at=min(item.occurred_at, now),
                synced_at=now,
                **values,
            )
            made = await db.scalar(row.on_conflict_do_nothing().returning(IotAccessEvent.id))
            if made is None:
                kept = await db.scalar(select(IotAccessEvent).where(IotAccessEvent.client_id == item.client_id))
                same = kept is not None and all(getattr(kept, name) == value for name, value in values.items())
                reason = "" if same else "clientId"
        if reason:
            bad.append(Refused(kind="event", index=index, reason=reason))
    return bad


async def positions(
    db: AsyncSession, vehicle: Vehicle, items: Sequence[PositionIn], now: datetime, source: str = "tracker"
) -> list[Refused]:
    """Only while the bus is on a trip. Anywhere else the place of a vehicle would tell where its driver is, so it is
    refused and never stored."""
    if not items:
        return []
    rule = await policy.settings(db, vehicle.id)
    first = min(item.at for item in items)
    stmt = select(TransportTrip).where(TransportTrip.vehicle_id == vehicle.id, TransportTrip.started_at.is_not(None))
    ended = (TransportTrip.ended_at.is_(None)) | (TransportTrip.ended_at >= first)
    trips = (await db.scalars(stmt.where(ended).order_by(TransportTrip.started_at.desc()).limit(50))).all()
    bad: list[Refused] = []
    for index, item in enumerate(items):
        trip = next(
            (
                trip
                for trip in trips
                if trip.started_at is not None
                and trip.started_at <= item.at
                and (item.at <= trip.ended_at if trip.ended_at else trip.status == "running")
            ),
            None,
        )
        if trip is None or not in_time(item.at, now):
            bad.append(Refused(kind="position", index=index, reason="time" if trip else "trip"))
            continue
        # A tracker's clock may run a little ahead: the position then counts as taken now, never later.
        taken = item.model_copy(update={"at": min(item.at, now)})
        if not await policy.store(db, trip, rule, source, taken, now):
            bad.append(Refused(kind="position", index=index, reason="source"))
    return bad
