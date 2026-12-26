"""M66 tenant and trip scope."""

from sqlalchemy import ColumnElement, Select, false, or_, select

from nexus.core.permissions import Authorized
from nexus.modules.m01.places import campuses_at
from nexus.modules.m02.models import Person
from nexus.modules.m13.models import Learner
from nexus.modules.m14.models import current_guardians
from nexus.modules.m47.service import not_found
from nexus.modules.m52.service import own_learners
from nexus.modules.m53.service import profiles
from nexus.modules.m54.service import values
from nexus.modules.m64.service import staff_id
from nexus.modules.m66.models import Trip, TripLearner, TripRollCall, TripRollCallMark, TripStaff, TripVersion
from nexus.modules.m66.schemas import TripOut, TripRollCallOut

READ = "m66.trips.read"
MANAGE = "m66.trips.manage"
FAMILY = "m66.consent.give"
RECORD = "m66.rollcall.record"


async def staffed(auth: Authorized) -> Select[str]:
    staff = await staff_id(auth)
    return select(Trip.id).where(
        or_(
            Trip.leader_staff_profile_id == staff,
            Trip.id.in_(select(TripStaff.trip_id).where(TripStaff.staff_profile_id == staff)),
        )
    )


def managed(auth: Authorized) -> Select[str]:
    """Trips of the campuses where the person may manage trips (NEX-882)."""
    return select(Trip.id).where(Trip.campus_id.in_(campuses_at(auth, MANAGE)))


async def manages(auth: Authorized, trip_id: str) -> bool:
    return await auth.ctx.db.scalar(managed(auth).where(Trip.id == trip_id)) is not None


async def full(auth: Authorized) -> ColumnElement[bool]:
    """Trips seen as staff, with everybody on them."""
    return or_(Trip.id.in_(managed(auth)), Trip.id.in_(await staffed(auth)))


def family(auth: Authorized) -> Select[str]:
    return select(Trip.id).where(
        Trip.status != "planning",
        Trip.id.in_(select(TripLearner.trip_id).where(TripLearner.learner_id.in_(own_learners(auth)))),
    )


async def scope(auth: Authorized) -> Select[Trip]:
    return select(Trip).where(or_(await full(auth), Trip.id.in_(family(auth))))


async def scoped_trip(auth: Authorized, trip_id: str, *, lock: bool = False) -> Trip:
    if "\x00" in trip_id:
        raise not_found()
    stmt = (await scope(auth)).where(Trip.id == trip_id)
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    row = await auth.ctx.db.scalar(stmt)
    if row is None:
        raise not_found()
    return row


async def full_scope(auth: Authorized, trip_id: str) -> bool:
    return await auth.ctx.db.scalar(select(Trip.id).where(Trip.id == trip_id, await full(auth))) is not None


async def signable(auth: Authorized) -> Select[str]:
    kinds = {p.kind for p in await profiles(auth)}
    person = auth.ctx.person_id
    linked = select(current_guardians.c.learner_person_id).where(current_guardians.c.guardian_person_id == person)
    return (
        select(Learner.id)
        .join(Person, Person.id == Learner.person_id)
        .where(
            Person.retention_state == "active",
            or_(
                (Person.is_minor & Person.id.in_(linked)) if "guardian" in kinds else false(),
                (~Person.is_minor & (Person.id == person)) if "learner" in kinds else false(),
            ),
        )
    )


async def trip_out(auth: Authorized, row: Trip) -> TripOut:
    db = auth.ctx.db
    learners = select(TripLearner.learner_id).where(TripLearner.trip_id == row.id)
    if not await full_scope(auth, row.id):
        learners = learners.where(TripLearner.learner_id.in_(own_learners(auth)))
    return TripOut.model_validate(
        {
            **values(row, TripOut, "staff_staff_profile_ids", "learner_ids", "consent_learner_ids"),
            "consent_learner_ids": list(await db.scalars((await signable(auth)).where(Learner.id.in_(learners))))
            if auth.grants.has(FAMILY)
            else [],
            "staff_staff_profile_ids": list(
                await db.scalars(
                    select(TripStaff.staff_profile_id).where(TripStaff.trip_id == row.id).order_by(TripStaff.position)
                )
            ),
            "learner_ids": list(await db.scalars(learners.order_by(TripLearner.position))),
        }
    )


async def roll_out(auth: Authorized, row: TripRollCall) -> TripRollCallOut:
    marks = select(TripRollCallMark).where(TripRollCallMark.roll_call_id == row.id)
    if not await full_scope(auth, row.trip_id):
        marks = marks.where(TripRollCallMark.learner_id.in_(own_learners(auth)))
    return TripRollCallOut.model_validate(
        {
            **values(row, TripRollCallOut, "marks"),
            "marks": [
                {"learnerId": mark.learner_id, "status": mark.status}
                for mark in await auth.ctx.db.scalars(marks.order_by(TripRollCallMark.position))
            ],
        }
    )


async def current_version(auth: Authorized, trip: Trip) -> TripVersion:
    row = await auth.ctx.db.scalar(
        select(TripVersion).where(TripVersion.trip_id == trip.id, TripVersion.version == trip.current_version)
    )
    if row is None:
        raise not_found()
    return row


def self_learners(auth: Authorized) -> Select[str]:
    return select(Learner.id).where(Learner.person_id == auth.ctx.person_id)
