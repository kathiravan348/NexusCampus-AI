"""Physical inspection is separate from the end tap. Later scans invalidate earlier clearance."""

from datetime import UTC, date, datetime
from typing import Literal
from uuid import UUID, uuid4

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.entitlements import module_enabled
from nexus.core.models import Base
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m02.models import Person
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict, not_found, own_active_staff
from nexus.modules.m52 import duties, transfer
from nexus.modules.m52.models import BoardingScan, TransportRoute, TransportTrip
from nexus.modules.m52.transfer_models import Replacement
from nexus.modules.m52.writes import Writer
from nexus.modules.m60.write_router import ClientId, RecordId, UtcInstant, WriteInput


class Inspection(Base):
    __tablename__ = "bus_inspections"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["transport_trips.id", "transport_trips.tenant_id"]),
        sa.ForeignKeyConstraint(["staff_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "client_id", name="bus_inspections_tenant_id_client_id_key"),
        sa.UniqueConstraint(
            "tenant_id", "trip_id", "scan_count", name="bus_inspections_tenant_id_trip_id_scan_count_key"
        ),
        sa.CheckConstraint("scan_count>=0", name="count"),
    )
    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    staff_id: Mapped[str] = mapped_column(sa.String(128))
    scan_count: Mapped[int] = mapped_column(sa.Integer())
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))


class Inspect(WriteInput):
    trip_id: RecordId
    scan_count: int
    inspected_empty: Literal[True]
    client_id: ClientId
    at: UtcInstant


class Summary(Contract):
    id: str
    scan_count: int
    remaining: list[str]
    cleared: bool


class Arrival(Contract):
    learner_id: str


async def snapshot(auth: Authorized, trip: TransportTrip) -> tuple[Summary, set[str]]:
    db = auth.ctx.db
    onboard: dict[str, str] = {}
    arrived = set()
    count = 0
    stmt = (
        sa.select(BoardingScan, Person)
        .select_from(BoardingScan)
        .join(Learner, Learner.id == BoardingScan.learner_id)
        .join(Person, Person.id == Learner.person_id)
        .where(BoardingScan.trip_id == trip.id)
        .order_by(BoardingScan.at, BoardingScan.id)
    )
    for mark, person in await db.execute(stmt):
        count += 1
        if mark.event == "boarded":
            onboard[mark.learner_id] = person.preferred_name or person.legal_name
            arrived.discard(mark.learner_id)
        elif mark.event == "alighted" and onboard.pop(mark.learner_id, None) is not None:
            arrived.add(mark.learner_id)
    change = await db.get(Replacement, trip.id)
    if change:
        for rider in await transfer.passengers(auth, trip, change):
            if not rider.transferred:
                onboard[rider.id] = rider.name
    verified = await db.scalar(
        sa.select(Inspection.id).where(Inspection.trip_id == trip.id, Inspection.scan_count == count)
    )
    return Summary(
        id=trip.id, scan_count=count, remaining=list(onboard.values()), cleared=bool(verified and not onboard)
    ), arrived


async def check(auth: Authorized, trip: TransportTrip, at: datetime) -> Summary:
    staff = await own_active_staff(auth)
    resource, zone, _ = await duties.place(auth, trip, duties.TAKE)
    if (
        staff not in (trip.taker_id, trip.backup_id)
        or trip.status not in ("running", "completed")
        or at.astimezone(zone).date() != trip.date
        or not await duties.eligible(auth, trip, resource, staff)
    ):
        raise not_found()
    return (await snapshot(auth, trip))[0]


async def inspect(writer: Writer, data: Inspect) -> Summary:
    await writer.serialize(f"inspection:{data.client_id}")
    trip = await writer.get(TransportTrip, data.trip_id, lock=True)
    summary = await check(writer.auth, trip, data.at)
    db = writer.auth.ctx.db
    existing = await db.scalar(sa.select(Inspection).where(Inspection.client_id == data.client_id))
    if existing:
        if (existing.trip_id, existing.staff_id, existing.scan_count) != (trip.id, writer.staff_id, data.scan_count):
            raise conflict()
        return summary
    if (
        not trip.ended_at
        or data.at < trip.ended_at
        or data.at > datetime.now(UTC)
        or summary.cleared
        or summary.remaining
        or summary.scan_count != data.scan_count
    ):
        raise conflict()
    row = Inspection(
        id=str(uuid4()),
        tenant_id=writer.tenant_id,
        trip_id=trip.id,
        staff_id=writer.staff_id,
        client_id=data.client_id,
        scan_count=data.scan_count,
        at=data.at,
    )
    db.add(row)
    await writer.audit("busInspection", row.id, "scanCount", "at")
    return summary.model_copy(update={"cleared": True})


async def suggestions(auth: Authorized, day: date, roster: set[str], page: PageQuery) -> Page[Arrival]:
    db = auth.ctx.db
    ids: set[str] = set()
    if await module_enabled(db, auth.ctx.tenant.tenant_id, "M52"):
        stmt = (
            sa.select(TransportTrip)
            .join(TransportRoute, TransportTrip.route_id == TransportRoute.id)
            .where(
                TransportTrip.date == day, TransportTrip.status == "completed", TransportRoute.direction == "to_campus"
            )
        )
        for trip in await db.scalars(stmt):
            summary, arrived = await snapshot(auth, trip)
            if summary.cleared:
                ids.update(arrived & roster)
    rows = [Arrival(learner_id=i) for i in sorted(ids)]
    return Page.of(rows[page.offset : page.offset + page.page_size], len(rows), page)
