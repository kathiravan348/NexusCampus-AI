"""Shared collector eligibility and court-restriction checks for M85 and M66 (NEX-834)."""

from datetime import date, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import or_, select, true

from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Campus, Institution
from nexus.modules.m02.models import Person
from nexus.modules.m13.models import Learner
from nexus.modules.m14.models import AuthorisedPickup, GuardianRelationship
from nexus.modules.m47.service import forbidden
from nexus.modules.m60.models import GateRestriction
from nexus.modules.m60.writes import invalid_field


def _norm_names(*values: str | None) -> set[str]:
    return {v.strip().casefold() for v in values if v and v.strip()}


async def _handover_day(auth: Authorized, at: datetime, campus_id: str | None) -> date:
    db = auth.ctx.db
    zone: str | None = None
    if campus_id is not None:
        zone = await db.scalar(
            select(Institution.time_zone)
            .join(Campus, Campus.institution_id == Institution.id)
            .where(Campus.id == campus_id)
        )
    if zone is None:
        zone = await db.scalar(select(Institution.time_zone).order_by(Institution.id).limit(1))
    if zone is None:
        raise forbidden()
    return at.astimezone(ZoneInfo(zone)).date()


async def _has_gate_restriction(auth: Authorized, learner_id: str, names: set[str], day: date) -> bool:
    if not names:
        return False
    rows = await auth.ctx.db.scalars(
        select(GateRestriction.subject_name).where(
            GateRestriction.tenant_id == auth.ctx.tenant.tenant_id,
            GateRestriction.active_from <= day,
            or_(GateRestriction.active_to.is_(None), GateRestriction.active_to >= day),
            or_(
                (GateRestriction.kind.in_(("custody_limit", "pickup_blocked")))
                & (GateRestriction.learner_id == learner_id),
                GateRestriction.kind == "deny_entry",
            ),
        )
    )
    return any(subject.strip().casefold() in names for subject in rows)


async def verify_collector(
    auth: Authorized,
    *,
    learner_id: str,
    collector_kind: str,
    collector_ref_id: str | None,
    at: datetime,
    campus_id: str | None = None,
    restrictions_only: bool = False,
) -> None:
    """Verify collector rights for `at` in the institution's time zone; refuse with no detail.

    With `restrictions_only`, a pickup right that has ended since is fine but a court or gate restriction is not.
    """
    ctx = auth.ctx
    db = ctx.db
    learner = await db.scalar(select(Learner).where(Learner.id == learner_id))
    if learner is None:
        raise invalid_field("learnerId")
    day = await _handover_day(auth, at, campus_id)

    if collector_kind == "guardian":
        if collector_ref_id is None or "\x00" in collector_ref_id:
            raise invalid_field("collectorRefId")
        allowed = await db.scalar(
            select(GuardianRelationship.id)
            .where(
                GuardianRelationship.tenant_id == ctx.tenant.tenant_id,
                GuardianRelationship.learner_person_id == learner.person_id,
                GuardianRelationship.guardian_person_id == collector_ref_id,
                GuardianRelationship.pickup_right == "allowed",
                GuardianRelationship.effective_from <= day,
                or_(GuardianRelationship.effective_to.is_(None), GuardianRelationship.effective_to >= day),
            )
            .limit(1)
        )
        if allowed is None and not restrictions_only:
            raise invalid_field("collectorRefId")
        restricted = await db.scalar(
            select(GuardianRelationship.id)
            .where(
                GuardianRelationship.tenant_id == ctx.tenant.tenant_id,
                GuardianRelationship.learner_person_id == learner.person_id,
                GuardianRelationship.guardian_person_id == collector_ref_id,
                GuardianRelationship.pickup_right == "court_restricted",
                GuardianRelationship.effective_from <= day,
                or_(GuardianRelationship.effective_to.is_(None), GuardianRelationship.effective_to >= day),
            )
            .limit(1)
        )
        if restricted is not None:
            raise invalid_field("collectorRefId")
        guardian_person = await db.scalar(select(Person).where(Person.id == collector_ref_id))
        names = _norm_names(
            guardian_person.legal_name if guardian_person else None,
            guardian_person.preferred_name if guardian_person else None,
        )
        if await _has_gate_restriction(auth, learner.id, names, day):
            raise invalid_field("collectorRefId")
        return

    if collector_kind == "authorised_person":
        if collector_ref_id is None or "\x00" in collector_ref_id:
            raise invalid_field("collectorRefId")
        pickup = await db.scalar(
            select(AuthorisedPickup).where(
                AuthorisedPickup.tenant_id == ctx.tenant.tenant_id,
                AuthorisedPickup.id == collector_ref_id,
                AuthorisedPickup.learner_person_id == learner.person_id,
                true()
                if restrictions_only
                else (AuthorisedPickup.valid_from <= day)
                & or_(AuthorisedPickup.valid_to.is_(None), AuthorisedPickup.valid_to >= day),
            )
        )
        if pickup is None:
            raise invalid_field("collectorRefId")
        names = _norm_names(pickup.name)
        if await _has_gate_restriction(auth, learner.id, names, day):
            raise invalid_field("collectorRefId")
        restricted_people = await db.scalars(
            select(Person)
            .join(GuardianRelationship, GuardianRelationship.guardian_person_id == Person.id)
            .where(
                GuardianRelationship.tenant_id == ctx.tenant.tenant_id,
                GuardianRelationship.learner_person_id == learner.person_id,
                GuardianRelationship.pickup_right == "court_restricted",
                GuardianRelationship.effective_from <= day,
                or_(GuardianRelationship.effective_to.is_(None), GuardianRelationship.effective_to >= day),
            )
        )
        for person in restricted_people:
            if _norm_names(person.legal_name, person.preferred_name) & names or (
                person.phone is not None and person.phone == pickup.phone
            ):
                raise invalid_field("collectorRefId")
        return

    if collector_kind not in ("staff", "transport"):
        raise invalid_field("collectorKind")


async def allowed_collectors_for_learners(
    auth: Authorized,
    learner_ids: list[str],
    at: datetime,
    campus_id: str | None = None,
) -> dict[str, list[tuple[str, str, str]]]:
    """Return allowed (non-restricted, active) collectors `(kind, ref_id, label)` per learner."""
    if not learner_ids:
        return {}
    db = auth.ctx.db
    day = await _handover_day(auth, at, campus_id)
    learners = list(await db.scalars(select(Learner).where(Learner.id.in_(learner_ids))))
    if not learners:
        return {}
    person_to_learners: dict[str, list[str]] = {}
    for lr in learners:
        person_to_learners.setdefault(lr.person_id, []).append(lr.id)
    person_ids = list(person_to_learners)

    out: dict[str, list[tuple[str, str, str]]] = {lid: [] for lid in learner_ids}

    # Guardians with active pickup_right = allowed and no active court restriction.
    g_rows = await db.execute(
        select(GuardianRelationship, Person)
        .join(Person, Person.id == GuardianRelationship.guardian_person_id)
        .where(
            GuardianRelationship.tenant_id == auth.ctx.tenant.tenant_id,
            GuardianRelationship.learner_person_id.in_(person_ids),
            GuardianRelationship.effective_from <= day,
            or_(GuardianRelationship.effective_to.is_(None), GuardianRelationship.effective_to >= day),
        )
    )
    restricted_pairs: set[tuple[str, str]] = set()
    restricted_by_learner: dict[str, tuple[set[str], set[str]]] = {}
    allowed_g: list[tuple[str, str, Person]] = []
    for rel, person in g_rows:
        if rel.pickup_right == "court_restricted":
            restricted_pairs.add((rel.learner_person_id, rel.guardian_person_id))
            r_names, r_phones = restricted_by_learner.setdefault(rel.learner_person_id, (set(), set()))
            r_names.update(_norm_names(person.legal_name, person.preferred_name))
            if person.phone:
                r_phones.add(person.phone)
        elif rel.pickup_right == "allowed":
            allowed_g.append((rel.learner_person_id, rel.guardian_person_id, person))

    seen: set[tuple[str, str, str]] = set()
    for lp_id, gp_id, person in allowed_g:
        if (lp_id, gp_id) in restricted_pairs:
            continue
        label = person.preferred_name or person.legal_name
        p_names = _norm_names(person.legal_name, person.preferred_name)
        for lid in person_to_learners.get(lp_id, []):
            if await _has_gate_restriction(auth, lid, p_names, day):
                continue
            key = (lid, "guardian", gp_id)
            if key not in seen:
                seen.add(key)
                out[lid].append(("guardian", gp_id, label))

    p_rows = await db.scalars(
        select(AuthorisedPickup)
        .where(
            AuthorisedPickup.tenant_id == auth.ctx.tenant.tenant_id,
            AuthorisedPickup.learner_person_id.in_(person_ids),
            AuthorisedPickup.valid_from <= day,
            or_(AuthorisedPickup.valid_to.is_(None), AuthorisedPickup.valid_to >= day),
        )
        .order_by(AuthorisedPickup.name, AuthorisedPickup.id)
    )
    for pickup in p_rows:
        p_names = _norm_names(pickup.name)
        r_names, r_phones = restricted_by_learner.get(pickup.learner_person_id, (set(), set()))
        if (p_names & r_names) or (pickup.phone in r_phones):
            continue
        for lid in person_to_learners.get(pickup.learner_person_id, []):
            if await _has_gate_restriction(auth, lid, p_names, day):
                continue
            key = (lid, "authorised_person", pickup.id)
            if key not in seen:
                seen.add(key)
                out[lid].append(("authorised_person", pickup.id, f"{pickup.name} ({pickup.relationship_label})"))
    return out
