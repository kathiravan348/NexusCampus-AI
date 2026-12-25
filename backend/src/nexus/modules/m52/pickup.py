"""One-day pickup messages. Never a release or permission to collect."""

from datetime import UTC, datetime
from typing import Literal
from uuid import uuid4

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.entitlements import module_enabled
from nexus.core.models import Base
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized, Resource
from nexus.core.schemas import Contract
from nexus.modules.m47.service import conflict, forbidden, not_found, own_active_staff
from nexus.modules.m52 import duties, service
from nexus.modules.m52.models import TransportTrip
from nexus.modules.m52.writes import Writer
from nexus.modules.m60.service import PICKUP_VERIFY
from nexus.modules.m60.write_router import RecordId, WriteInput

Desk = Literal["family", "school", "bus", "gate"]
RIGHTS = {"family": service.READ, "school": service.MANAGE, "bus": duties.TAKE, "gate": PICKUP_VERIFY}


class Action(Base):
    __tablename__ = "bus_pickup_actions"
    __table_args__ = (
        *(
            sa.ForeignKeyConstraint([key + "_id", "tenant_id"], [table + ".id", table + ".tenant_id"])
            for key, table in (("trip", "transport_trips"), ("learner", "learners"), ("person", "people"))
        ),
        sa.UniqueConstraint("tenant_id", "trip_id", "learner_id", "step", name="uq_bus_pickup_step"),
        sa.CheckConstraint("step IN ('family','school','bus','gate')", name="step"),
    )
    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    person_id: Mapped[str] = mapped_column(sa.String(128))
    step: Mapped[str] = mapped_column(sa.Text())
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Choice(WriteInput):
    trip_id: RecordId
    learner_id: RecordId


class Pickup(Contract):
    trip_id: str
    learner_id: str
    route: str
    name: str
    requested: bool
    approved: bool
    bus: bool
    gate: bool
    boarded: bool


def _clock() -> datetime:
    return datetime.now(UTC)


_ROWS = sa.text("""
SELECT DISTINCT t.id AS trip_id,l.id AS learner_id,r.name AS route,
 coalesce(nullif(p.preferred_name,''),p.legal_name) AS name,
 i.group_id,i.id AS institution_id,c.id AS campus_id, f.person_id AS requester,
 f.id IS NOT NULL AS requested,s.id IS NOT NULL AS approved,
 b.id IS NOT NULL AS bus,a.id IS NOT NULL AS gate,
 EXISTS(SELECT 1 FROM boarding_scans x WHERE x.trip_id=t.id AND x.learner_id=l.id AND x.event='boarded') AS boarded,
 t.status='scheduled' AND (CAST(:clock AS timestamptz) AT TIME ZONE i.time_zone)::time <
 (SELECT st.scheduled_time::time FROM transport_route_stops st WHERE st.route_id=r.id ORDER BY st.stop_order LIMIT 1)
 AS open
FROM transport_trips t JOIN transport_routes r ON t.route_id=r.id
JOIN campuses c ON r.campus_id=c.id JOIN institutions i ON i.id=c.institution_id
JOIN stop_assignments d ON d.route_id=r.id AND t.date BETWEEN d.valid_from AND coalesce(d.valid_to,'infinity'::date)
JOIN learners l ON l.id=d.learner_id AND l.institution_id=i.id JOIN people p ON p.id=l.person_id
LEFT JOIN bus_pickup_actions f ON f.trip_id=t.id AND f.learner_id=l.id AND f.step='family'
LEFT JOIN bus_pickup_actions s ON s.trip_id=t.id AND s.learner_id=l.id AND s.step='school'
LEFT JOIN bus_pickup_actions b ON b.trip_id=t.id AND b.learner_id=l.id AND b.step='bus'
LEFT JOIN bus_pickup_actions a ON a.trip_id=t.id AND a.learner_id=l.id AND a.step='gate'
JOIN guardian_relationships g ON g.learner_person_id=p.id AND g.guardian_person_id=coalesce(f.person_id,:person)
WHERE t.date=(CAST(:clock AS timestamptz) AT TIME ZONE i.time_zone)::date
 AND r.direction='from_campus' AND t.status IN ('scheduled','running')
AND g.parental_responsibility AND g.pickup_right='allowed'
AND t.date BETWEEN g.effective_from AND coalesce(g.effective_to,'infinity'::date)
AND NOT EXISTS (SELECT 1 FROM gate_restrictions z WHERE z.learner_id=l.id
 AND t.date BETWEEN z.active_from AND coalesce(z.active_to,'infinity'::date))
AND (:trip='' OR (t.id=:trip AND l.id=:learner))
AND ((:desk='family' AND g.guardian_person_id=:person) OR (:desk='school' AND f.id IS NOT NULL)
 OR (:desk='gate' AND s.id IS NOT NULL) OR (:desk='bus' AND s.id IS NOT NULL AND :staff IN (t.taker_id,t.backup_id)))
ORDER BY trip_id,learner_id
""")


async def visible(auth: Authorized, desk: Desk, choice: Choice | None = None) -> list[Pickup]:
    ctx = auth.ctx
    right = RIGHTS[desk]
    if not auth.grants.has(right) or not ctx.person_id:
        raise forbidden()
    if not await module_enabled(ctx.db, ctx.tenant.tenant_id, "M60"):
        if choice:
            raise forbidden()
        return []
    staff = await own_active_staff(auth) if desk != "family" else ""
    params = {
        "clock": _clock(),
        "person": ctx.person_id,
        "staff": staff,
        "desk": desk,
        "trip": choice.trip_id if choice else "",
        "learner": choice.learner_id if choice else "",
    }
    result = []
    for row in (await ctx.db.execute(_ROWS, params)).mappings():
        resource = Resource(
            group_id=row["group_id"],
            institution_id=row["institution_id"],
            campus_id=row["campus_id"],
            owner_user_id=ctx.user_id if desk == "family" else None,
        )
        if not auth.grants.allows(right, resource):
            continue
        if desk == "bus":
            trip = await ctx.db.get(TransportTrip, row["trip_id"])
            if not trip or not await duties.eligible(auth, trip, resource, staff):
                continue
        if not row["requested"] and not row["open"]:
            continue
        if choice and desk == "school" and row["requester"] == ctx.person_id:
            raise forbidden()
        result.append(Pickup.model_validate({k: row[k] for k in Pickup.model_fields}))
    return result


async def listing(auth: Authorized, desk: Desk, page: PageQuery) -> Page[Pickup]:
    rows = await visible(auth, desk)
    return Page.of(rows[page.offset : page.offset + page.page_size], len(rows), page)


async def record(auth: Authorized, desk: Desk, choice: Choice) -> Pickup:
    ctx = auth.ctx
    if not auth.grants.has(RIGHTS[desk]) or not ctx.person_id:
        raise forbidden()
    writer = Writer(auth, RIGHTS[desk], ctx.person_id)
    await writer.get(TransportTrip, choice.trip_id, lock=True)
    rows = await visible(auth, desk, choice)
    if not rows:
        raise not_found()
    row = rows[0]
    field = {"family": "requested", "school": "approved", "bus": "bus", "gate": "gate"}[desk]
    if getattr(row, field):
        raise conflict()
    action = Action(
        id=str(uuid4()),
        tenant_id=writer.tenant_id,
        trip_id=row.trip_id,
        learner_id=row.learner_id,
        step=desk,
        person_id=ctx.person_id,
        at=datetime.now(UTC),
    )
    ctx.db.add(action)
    await Writer(auth, "m52.pickup." + desk, ctx.person_id).audit("busPickup", action.id, field)
    return row.model_copy(update={field: True})
