"""M52 read scope and ordered route stops."""

from datetime import date

from sqlalchemy import Select, func, or_, select

from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.modules.m13.models import Learner
from nexus.modules.m14.models import GuardianRelationship
from nexus.modules.m47.service import not_found
from nexus.modules.m52.models import RouteStop, StopAssignment, TransportRoute, TransportTrip
from nexus.modules.m52.schemas import RouteStopOut, TransportRouteOut
from nexus.modules.m56.service import filter_value as filter_value
from nexus.modules.m60.service import invalid_query, tenant_today

READ = "m52.transport.read"
MANAGE = "m52.transport.manage"
RECORD = "m52.boarding.record"


def crew(auth: Authorized) -> bool:
    return auth.grants.has(MANAGE) or auth.grants.has(RECORD)


def own_learners(auth: Authorized) -> Select[str]:
    person = auth.ctx.person_id
    linked = select(GuardianRelationship.learner_person_id).where(GuardianRelationship.guardian_person_id == person)
    return select(Learner.id).where(or_(Learner.person_id == person, Learner.person_id.in_(linked)))


async def scoped_trips(auth: Authorized) -> Select[str]:
    stmt = select(TransportTrip.id)
    if crew(auth):
        return stmt
    today = await tenant_today(auth)
    routes = select(StopAssignment.route_id).where(
        StopAssignment.learner_id.in_(own_learners(auth)),
        or_(
            StopAssignment.valid_to.is_(None),
            (StopAssignment.valid_from <= today) & (StopAssignment.valid_to >= today),
        ),
    )
    return stmt.where(TransportTrip.route_id.in_(routes))


async def require_trip(auth: Authorized, trip_id: str) -> None:
    if "\x00" in trip_id:
        raise not_found()
    stmt = (await scoped_trips(auth)).where(TransportTrip.id == trip_id)
    if await auth.ctx.db.scalar(stmt) is None:
        raise not_found()


async def route_out(auth: Authorized, route: TransportRoute) -> TransportRouteOut:
    rows = await auth.ctx.db.scalars(
        select(RouteStop).where(RouteStop.route_id == route.id).order_by(RouteStop.stop_order)
    )
    stops = [
        RouteStopOut(
            id=row.id,
            name=row.name,
            order=row.stop_order,
            scheduled_time=row.scheduled_time,
            latitude=row.latitude,
            longitude=row.longitude,
        )
        for row in rows
    ]
    return TransportRouteOut(
        id=route.id,
        tenant_id=route.tenant_id,
        campus_id=route.campus_id,
        code=route.code,
        name=route.name,
        direction=route.direction,
        active=route.active,
        stops=stops,
    )


async def route_page(auth: Authorized, stmt: Select[TransportRoute], page: PageQuery) -> Page[TransportRouteOut]:
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(stmt.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(stmt.limit(page.page_size).offset(page.offset))
    return Page.of([await route_out(auth, row) for row in rows], total, page)


def active_filter(value: str | None) -> bool | None:
    value = filter_value(value, "active", ("true", "false"))
    return None if value is None else value == "true"


def date_filter(value: str | None) -> date | None:
    value = filter_value(value, "date")
    if value is None:
        return None
    try:
        parsed = date.fromisoformat(value)
        if parsed.isoformat() != value:
            raise ValueError
        return parsed
    except ValueError:
        raise invalid_query("date", "Invalid filter value") from None
