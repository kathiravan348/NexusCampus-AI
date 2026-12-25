"""Only assigned staff get a service-day roster. No family or contact fields."""

from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from pydantic import Field
from sqlalchemy import or_, select

from nexus.core.errors import ApiError
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized, Resource, load_grants
from nexus.core.schemas import Contract
from nexus.modules.m01.models import Campus, Institution
from nexus.modules.m02.models import Person, RoleProfile, User
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict, not_found, own_active_staff
from nexus.modules.m52.models import (
    BoardingScan,
    DriverAssignment,
    RouteStop,
    StopAssignment,
    TransportRoute,
    TransportTrip,
)
from nexus.modules.m52.schemas import BoardingScanIn
from nexus.modules.m52.service import MANAGE
from nexus.modules.m52.transfer_models import Replacement
from nexus.modules.m52.writes import Writer
from nexus.modules.m60.write_router import RecordId, WriteInput

TAKE = "m52.attendance.take"


class DutyIn(WriteInput):
    dispatch_phone: str | None = Field(default=None, pattern=r"^\+[1-9]\d{6,14}$")
    taker_id: RecordId | None
    backup_id: RecordId | None


class Candidate(Contract):
    id: str
    name: str


class DutyOut(Contract):
    dispatch_phone: str | None
    id: str
    taker_id: str | None
    backup_id: str | None
    candidates: list[Candidate]


class Mark(Contract):
    event: str
    staff_name: str


class Rider(Contract):
    learner_id: str
    name: str
    stop_id: str
    stop: str
    marks: list[Mark]


class Roster(Contract):
    dispatch_phone: str | None
    stops: list[str]
    vehicle_id: str
    id: str
    date: date
    route: str
    completed: bool
    running: bool
    riders: list[Rider]


async def place(auth: Authorized, trip: TransportTrip, right: str) -> tuple[Resource, ZoneInfo, str]:
    row = (
        await auth.ctx.db.execute(
            select(Campus, Institution, TransportRoute)
            .select_from(TransportRoute)
            .join(Campus, Campus.id == TransportRoute.campus_id)
            .join(Institution, Institution.id == Campus.institution_id)
            .where(TransportRoute.id == trip.route_id)
        )
    ).one()
    campus, school, route = row
    resource = Resource(
        group_id=school.group_id,
        institution_id=school.id,
        campus_id=campus.id,
        owner_user_id=auth.ctx.user_id if right == "m52.leader.mark" else None,
    )
    if not auth.grants.allows(right, resource):
        raise not_found()
    return resource, ZoneInfo(school.time_zone), route.name


async def eligible(
    auth: Authorized, trip: TransportTrip, resource: Resource, only: str | None = None
) -> list[Candidate]:
    db = auth.ctx.db
    crew = {trip.driver_staff_profile_id}
    change = await db.get(Replacement, trip.id)
    if change:
        crew.add(change.original_driver_id)
    for assignment in await db.scalars(
        select(DriverAssignment).where(
            DriverAssignment.vehicle_id.in_([trip.vehicle_id, change.original_id] if change else [trip.vehicle_id]),
            DriverAssignment.valid_from <= trip.date,
            or_(DriverAssignment.valid_to.is_(None), DriverAssignment.valid_to >= trip.date),
        )
    ):
        crew.add(assignment.attendant_staff_profile_id)
        if not trip.driver_staff_profile_id or (
            change and not change.original_driver_id and assignment.vehicle_id == change.original_id
        ):
            crew.add(assignment.driver_staff_profile_id)
    stmt = (
        select(RoleProfile, User.id, Person)
        .select_from(RoleProfile)
        .join(Person, Person.id == RoleProfile.person_id)
        .join(User, User.person_id == Person.id)
        .where(
            Person.retention_state == "active",
            User.status == "active",
            RoleProfile.kind == "staff",
            RoleProfile.status == "active",
            RoleProfile.institution_id == resource.institution_id,
            or_(RoleProfile.campus_id.is_(None), RoleProfile.campus_id == resource.campus_id),
            RoleProfile.effective_from <= trip.date,
            or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= trip.date),
        )
    )
    if only:
        stmt = stmt.where(RoleProfile.id == only, User.id == auth.ctx.user_id)
    choices = []
    for profile, user_id, person in await db.execute(stmt.order_by(RoleProfile.id)):
        grants = await load_grants(db, user_id, trip.date)
        if grants.allows(TAKE, resource) and (profile.id in crew or grants.allows("m17.attendance.mark", resource)):
            choices.append(Candidate(id=profile.id, name=person.preferred_name or person.legal_name))
    return choices


async def settings(auth: Authorized, trip: TransportTrip, change: DutyIn | None = None) -> DutyOut:
    await own_active_staff(auth)
    resource, _, _ = await place(auth, trip, MANAGE)
    choices = await eligible(auth, trip, resource)
    if change:
        if trip.status not in ("scheduled", "running"):
            raise conflict()
        if change.backup_id and (not change.taker_id or change.backup_id == change.taker_id):
            raise conflict()
        if {change.taker_id, change.backup_id} - {None, *(c.id for c in choices)}:
            raise not_found()
        if not change.taker_id:
            trip.leader_id = trip.leader_age = None
        trip.dispatch_phone = change.dispatch_phone
        trip.taker_id = change.taker_id
        trip.backup_id = change.backup_id
    return DutyOut(
        dispatch_phone=trip.dispatch_phone,
        id=trip.id,
        taker_id=trip.taker_id,
        backup_id=trip.backup_id,
        candidates=choices,
    )


async def check_scan(writer: Writer, data: BoardingScanIn) -> None:
    # Use the same lock order as replay on the manager endpoint.
    await writer.serialize(f"scan:{data.client_id}")
    trip = await writer.get(TransportTrip, data.trip_id, lock=True)
    resource, zone, _ = await place(writer.auth, trip, TAKE)
    if writer.staff_id not in (trip.taker_id, trip.backup_id) or not await eligible(
        writer.auth, trip, resource, writer.staff_id
    ):
        raise not_found()
    if (
        data.at.astimezone(zone).date() != trip.date
        or not trip.started_at
        or data.at < trip.started_at
        or data.at > datetime.now(UTC)
    ):
        raise conflict()
    assignment = await writer.auth.ctx.db.scalar(
        select(StopAssignment.id).where(
            StopAssignment.route_id == trip.route_id,
            StopAssignment.learner_id == data.learner_id,
            StopAssignment.stop_id == data.stop_id,
            StopAssignment.valid_from <= trip.date,
            or_(StopAssignment.valid_to.is_(None), StopAssignment.valid_to >= trip.date),
        )
    )
    if not assignment:
        raise not_found()


async def riders(auth: Authorized, trip: TransportTrip) -> list[Rider]:
    marks: dict[str, list[Mark]] = {}
    for mark, staff in await auth.ctx.db.execute(
        select(BoardingScan, Person)
        .select_from(BoardingScan)
        .join(RoleProfile, RoleProfile.id == BoardingScan.recorded_by_staff_profile_id)
        .join(Person, Person.id == RoleProfile.person_id)
        .where(BoardingScan.trip_id == trip.id)
        .order_by(BoardingScan.at)
    ):
        marks.setdefault(mark.learner_id, []).append(
            Mark(event=mark.event, staff_name=staff.preferred_name or staff.legal_name)
        )
    stmt = (
        select(StopAssignment, RouteStop, Person)
        .select_from(StopAssignment)
        .join(RouteStop, (RouteStop.route_id == StopAssignment.route_id) & (RouteStop.id == StopAssignment.stop_id))
        .join(Learner, Learner.id == StopAssignment.learner_id)
        .join(Person, Person.id == Learner.person_id)
        .where(
            StopAssignment.route_id == trip.route_id,
            StopAssignment.valid_from <= trip.date,
            or_(StopAssignment.valid_to.is_(None), StopAssignment.valid_to >= trip.date),
            Person.retention_state == "active",
        )
        .order_by(RouteStop.stop_order, StopAssignment.learner_id)
    )
    return [
        Rider(
            learner_id=a.learner_id,
            name=p.preferred_name or p.legal_name,
            stop_id=stop.id,
            stop=stop.name,
            marks=marks.get(a.learner_id, []),
        )
        for a, stop, p in await auth.ctx.db.execute(stmt)
    ]


async def roster(auth: Authorized, page: PageQuery) -> Page[Roster]:
    staff = await own_active_staff(auth)
    stmt = (
        select(TransportTrip)
        .where(
            or_(TransportTrip.taker_id == staff, TransportTrip.backup_id == staff),
            TransportTrip.status.in_(("scheduled", "running", "completed")),
        )
        .order_by(TransportTrip.id)
    )
    rows = []
    for trip in await auth.ctx.db.scalars(stmt):
        try:
            resource, zone, name = await place(auth, trip, TAKE)
        except ApiError as error:
            if error.status != 404:
                raise
            continue
        if trip.date == datetime.now(zone).date() and await eligible(auth, trip, resource, staff):
            rows.append(
                Roster(
                    id=trip.id,
                    date=trip.date,
                    route=name,
                    dispatch_phone=trip.dispatch_phone,
                    vehicle_id=trip.vehicle_id,
                    stops=list(
                        await auth.ctx.db.scalars(
                            select(RouteStop.name)
                            .where(RouteStop.route_id == trip.route_id)
                            .order_by(RouteStop.stop_order)
                        )
                    ),
                    completed=trip.status == "completed",
                    running=trip.status == "running",
                    riders=await riders(auth, trip),
                )
            )
    return Page.of(rows[page.offset : page.offset + page.page_size], len(rows), page)
