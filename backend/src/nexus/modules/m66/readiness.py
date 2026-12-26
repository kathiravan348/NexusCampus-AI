"""M66 trip readiness: what is still open before a trip leaves, worked out on each read (NEX-837, D333 (4))."""

from typing import Literal

from sqlalchemy import select

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.permissions import Authorized, Resource
from nexus.core.schemas import Contract
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m66 import groups_view, journey, movements, service, stays_view, travel_view
from nexus.modules.m66.consents import consent_states
from nexus.modules.m66.journey_schemas import JourneyParticipantOut, PersonKind
from nexus.modules.m66.models import RiskAssessment, Trip, TripPayment, TripVersion
from nexus.modules.m66.movement_checks import LEAVES
from nexus.modules.m66.schemas import Status

ReadinessCode = Literal[
    "risk_approval",
    "consent",
    "staff_active",
    "bus_places",
    "bus_checks",
    "driving_hours",
    "night_duty",
    "night_rooms",
    "cost",
    "school_contact",
    "groups",
]
ReadinessState = Literal["done", "open", "unchecked"]
NOT_SAFETY: frozenset[str] = frozenset({"cost", "school_contact", "groups"})


class ReadinessPersonOut(Contract):
    kind: PersonKind
    ref_id: str
    name: str


class ReadinessItemOut(Contract):
    code: ReadinessCode
    safety: bool
    state: ReadinessState
    open_count: int | None
    people: list[ReadinessPersonOut]
    waived_count: int | None


class ConsentPersonOut(Contract):
    learner_id: str
    name: str
    state: Literal["missing", "refused"]


class ConsentVersionOut(Contract):
    version: int
    given_count: int
    waiting: list[ConsentPersonOut]


class TripReadinessOut(Contract):
    trip_id: str
    trip_version: int
    trip_status: Status
    ready: bool
    items: list[ReadinessItemOut]
    consent_versions: list[ConsentVersionOut]


def _item(
    code: ReadinessCode,
    is_open: bool,
    *,
    count: int | None = None,
    people: list[JourneyParticipantOut] | None = None,
    waived: int | None = None,
) -> ReadinessItemOut:
    named = [ReadinessPersonOut(kind=p.kind, ref_id=p.ref_id, name=p.name) for p in people or []]
    return ReadinessItemOut(
        code=code,
        safety=code not in NOT_SAFETY,
        state="open" if is_open else "done",
        open_count=len(named) if people is not None else count,
        people=named,
        waived_count=waived,
    )


async def travellers(auth: Authorized, trip: Trip) -> list[JourneyParticipantOut]:
    """The people of this version, without those whose latest movement took them off the trip."""
    latest = {(m.person_kind, m.person_ref_id): m.kind for m in await movements.load_movements(auth, trip)}
    return [p for p in await journey.participants(auth, trip) if latest.get((p.kind, p.ref_id)) not in LEAVES]


async def _staff_away(auth: Authorized, trip: Trip, staff: list[JourneyParticipantOut]) -> list[JourneyParticipantOut]:
    plan = await service.current_version(auth, trip)
    _, tz, return_day = await travel_view.trip_school_context(auth, trip)
    first_day = plan.departs_at.astimezone(tz).date()
    active = set(
        await auth.ctx.db.scalars(
            select(RoleProfile.id).where(
                RoleProfile.id.in_([p.ref_id for p in staff]),
                RoleProfile.kind == "staff",
                RoleProfile.status == "active",
                RoleProfile.effective_from <= first_day,
                RoleProfile.effective_to.is_(None) | (RoleProfile.effective_to >= return_day),
            )
        )
    )
    return [p for p in staff if p.ref_id not in active]


async def items(auth: Authorized, trip: Trip, resource: Resource, staff_id: str | None) -> list[ReadinessItemOut]:
    db = auth.ctx.db
    plan = await service.current_version(auth, trip)
    people = await travellers(auth, trip)
    learners = [p for p in people if p.kind == "learner"]
    approved = await db.scalar(
        select(RiskAssessment.id)
        .where(RiskAssessment.trip_version_id == plan.id, RiskAssessment.approved_at.is_not(None))
        .limit(1)
    )
    consent = await consent_states(auth, trip, {p.ref_id for p in learners})
    no_consent = [p for p in learners if consent[p.ref_id] != "given"]
    away = await _staff_away(auth, trip, [p for p in people if p.kind == "staff"])
    out = [
        _item("risk_approval", approved is None),
        # A trip nobody travels on has nothing to agree to and nobody to take.
        _item("consent", bool(no_consent) or not learners, people=no_consent),
        _item("staff_active", bool(away) or all(p.kind != "staff" for p in people), people=away),
    ]

    groups = await groups_view.build_groups_view(auth, trip)
    placed = {(p.person_kind, p.person_ref_id): p.group_id for p in groups.placements}
    if groups.buses:
        travel = await travel_view.build_travel_view(auth, trip, resource, staff_id)
        no_bus = [p for p in people if (p.kind, p.ref_id) not in placed]
        waiting = sum(not b.ready_for_departure for b in travel.buses)
        out += [
            _item("bus_places", bool(no_bus), people=no_bus),
            _item("bus_checks", waiting > 0, count=waiting),
        ]
        if any(b.drivers for b in travel.buses):
            hours = _item("driving_hours", bool(travel.breaches), count=len(travel.breaches))
            # Without a rule nobody checked the hours, so the list must not call them done (D333 (5)).
            out.append(hours if travel.driving_rule else hours.model_copy(update={"state": "unchecked"}))
        no_phone = sum(b.school_phone is None for b in travel.buses)
        out.append(_item("school_contact", no_phone > 0, count=no_phone))
    if plan.overnight:
        stays = await stays_view.build_stays_view(auth, trip, resource, staff_id)
        no_room = {p.learner_id for night in stays.nights for p in night.unassigned_learners}
        roomless = [p for p in learners if p.ref_id in no_room]
        out += [
            _item("night_duty", bool(stays.nights_without_duty), count=len(stays.nights_without_duty)),
            _item("night_rooms", bool(roomless), people=roomless),
        ]
    if plan.cost_per_learner > 0:
        methods = {
            learner: method
            for learner, method in await db.execute(
                select(TripPayment.learner_id, TripPayment.method).where(TripPayment.trip_id == trip.id)
            )
        }
        unpaid = [p for p in learners if p.ref_id not in methods]
        if auth.grants.allows(service.MANAGE, resource):
            waived = sum(methods.get(p.ref_id) == "waived" for p in learners)
            out.append(_item("cost", bool(unpaid), people=unpaid, waived=waived))
        else:
            # Trip staff see that a cost is open, never whose or how many.
            out.append(_item("cost", bool(unpaid)))
    no_group = [p for p in learners if placed.get((p.kind, p.ref_id)) is None]
    out.append(_item("groups", bool(no_group), people=no_group))
    return out


async def _consent_versions(auth: Authorized, trip: Trip) -> list[ConsentVersionOut]:
    learners = [p for p in await travellers(auth, trip) if p.kind == "learner"]
    versions = await auth.ctx.db.scalars(
        select(TripVersion.version).where(TripVersion.trip_id == trip.id).order_by(TripVersion.version.desc())
    )
    out = []
    for version in list(versions):
        states = await consent_states(auth, trip, {p.ref_id for p in learners}, version)
        waiting = [
            ConsentPersonOut(learner_id=p.ref_id, name=p.name, state=state)
            for p in learners
            if (state := states[p.ref_id]) != "given"
        ]
        out.append(ConsentVersionOut(version=version, given_count=len(learners) - len(waiting), waiting=waiting))
    return out


async def get_readiness(auth: Authorized, trip_id: str) -> TripReadinessOut:
    trip, resource, staff_id = await journey.scoped_trip(auth, trip_id)
    rows = await items(auth, trip, resource, staff_id)
    return TripReadinessOut.model_validate(
        {
            "trip_id": trip.id,
            "trip_version": trip.current_version,
            "trip_status": trip.status,
            "ready": not any(row.safety and row.state == "open" for row in rows),
            "items": rows,
            "consent_versions": await _consent_versions(auth, trip),
        }
    )


async def require_ready(auth: Authorized, trip: Trip, staff_id: str | None) -> None:
    """No override: a trip is confirmed and started only while no safety item is open (D333 (4))."""
    rows = await items(auth, trip, await journey.place(auth, trip), staff_id)
    blocked = [row.code for row in rows if row.safety and row.state == "open"]
    if blocked:
        message = "A safety item of this trip is still open."
        raise ApiError(409, "conflict", message, [ApiErrorDetail(path=code, message=message) for code in blocked])
