"""Scoped safety reports and explicit acknowledgement by a second staff member."""

from datetime import UTC, datetime
from typing import Literal
from uuid import UUID, uuid4

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.errors import ApiError
from nexus.core.models import Base
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m47.service import conflict, not_found, own_active_staff
from nexus.modules.m52 import duties
from nexus.modules.m52.models import TransportTrip, Vehicle
from nexus.modules.m52.service import MANAGE
from nexus.modules.m52.writes import Writer
from nexus.modules.m60.write_router import ClientId, RecordId, UtcInstant, WriteInput


class Report(Base):
    __tablename__ = "bus_crew_reports"
    __table_args__ = (
        *(
            sa.ForeignKeyConstraint([key, "tenant_id"], [table + ".id", table + ".tenant_id"])
            for key, table in (
                ("trip_id", "transport_trips"),
                ("vehicle_id", "vehicles"),
                ("staff_id", "role_profiles"),
                ("acknowledged_by", "role_profiles"),
            )
        ),
        sa.UniqueConstraint("tenant_id", "client_id", name="bus_crew_reports_tenant_id_client_id_key"),
        sa.CheckConstraint("kind IN ('ready','defect','sos')", name="kind"),
    )
    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    vehicle_id: Mapped[str] = mapped_column(sa.String(128))
    staff_id: Mapped[str] = mapped_column(sa.String(128))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    kind: Mapped[str] = mapped_column(sa.Text())
    checks: Mapped[int] = mapped_column(sa.Integer())
    acknowledged_by: Mapped[str | None] = mapped_column(sa.String(128))
    acknowledged_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))


class CrewIn(WriteInput):
    trip_id: RecordId
    vehicle_id: RecordId
    client_id: ClientId
    at: UtcInstant
    kind: Literal["check", "sos"]
    brakes: bool
    doors: bool
    kit: bool


class Receipt(Contract):
    id: str
    kind: str
    acknowledged: bool


class Alert(Receipt):
    route: str
    plate: str
    checks: int
    at: datetime


async def send(writer: Writer, data: CrewIn) -> Receipt:
    db = writer.auth.ctx.db
    await writer.serialize(f"report:{data.client_id}")
    trip = await writer.get(TransportTrip, data.trip_id, lock=True)
    resource, zone, _ = await duties.place(writer.auth, trip, duties.TAKE)
    if (
        writer.staff_id not in (trip.taker_id, trip.backup_id)
        or trip.vehicle_id != data.vehicle_id
        or not await duties.eligible(writer.auth, trip, resource, writer.staff_id)
    ):
        raise not_found()
    checks = int(data.brakes) + 2 * int(data.doors) + 4 * int(data.kit)
    kind = "sos" if data.kind == "sos" else "ready" if checks == 7 else "defect"
    row = await db.scalar(sa.select(Report).where(Report.client_id == data.client_id))
    if row:
        if (row.staff_id, row.trip_id, row.kind, row.checks) != (writer.staff_id, trip.id, kind, checks):
            raise conflict()
    else:
        if data.at.astimezone(zone).date() != trip.date or data.at > datetime.now(UTC) or trip.status == "cancelled":
            raise conflict()
        if kind == "sos" and (trip.status == "completed" or datetime.now(zone).date() != trip.date):
            raise conflict()
        if kind != "sos" and trip.started_at and data.at > trip.started_at:
            raise conflict()
        row = Report(
            id=str(uuid4()),
            tenant_id=writer.tenant_id,
            trip_id=trip.id,
            vehicle_id=trip.vehicle_id,
            staff_id=writer.staff_id,
            client_id=data.client_id,
            kind=kind,
            checks=checks,
            at=data.at,
        )
        db.add(row)
        await writer.audit("busCrewReport", row.id, "kind", "checks", "at")
    return Receipt(id=row.id, kind=row.kind, acknowledged=row.acknowledged_by is not None)


async def visible(auth: Authorized, row: Report) -> str:
    trip = await auth.ctx.db.get(TransportTrip, row.trip_id)
    if not trip or row.kind == "ready":
        raise not_found()
    resource, _, name = await duties.place(auth, trip, MANAGE)
    right = "m85.emergency.manage" if row.kind == "sos" else "m59.facility.manage"
    if not auth.grants.allows(right, resource):
        raise not_found()
    return name


async def inbox(auth: Authorized, page: PageQuery) -> Page[Alert]:
    await own_active_staff(auth)
    rows = []
    for row in await auth.ctx.db.scalars(
        sa.select(Report).where(Report.kind != "ready", Report.acknowledged_by.is_(None)).order_by(Report.at.desc())
    ):
        try:
            name = await visible(auth, row)
        except ApiError as exc:
            if exc.status != 404:
                raise
            continue
        plate = await auth.ctx.db.scalar(sa.select(Vehicle.plate).where(Vehicle.id == row.vehicle_id))
        rows.append(
            Alert(
                id=row.id,
                kind=row.kind,
                acknowledged=False,
                route=name,
                plate=plate or "",
                checks=row.checks,
                at=row.at,
            )
        )
    return Page.of(rows[page.offset : page.offset + page.page_size], len(rows), page)


async def acknowledge(writer: Writer, key: str) -> Receipt:
    row = await writer.auth.ctx.db.scalar(sa.select(Report).where(Report.id == key).with_for_update())
    if not row or row.staff_id == writer.staff_id:
        raise not_found()
    await visible(writer.auth, row)
    if not row.acknowledged_by:
        row.acknowledged_by = writer.staff_id
        row.acknowledged_at = datetime.now(UTC)
        await writer.audit("busCrewReport", row.id, "acknowledgedBy", "acknowledgedAt")
    return Receipt(id=row.id, kind=row.kind, acknowledged=True)
