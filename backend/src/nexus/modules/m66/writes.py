"""M66 trip and risk writes."""

from datetime import UTC, datetime
from uuid import uuid4
from zoneinfo import ZoneInfo

from pydantic.alias_generators import to_camel
from sqlalchemy import delete, select

from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Campus, Institution
from nexus.modules.m01.places import campuses_at
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.service import tenant_today
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m61.places import learner_within
from nexus.modules.m66 import journey_checks, occasions, readiness, service
from nexus.modules.m66.models import (
    RiskAssessment,
    Trip,
    TripAiDraft,
    TripConsentFile,
    TripLearner,
    TripStaff,
    TripVersion,
)
from nexus.modules.m66.schemas import (
    CreateIn,
    DecideIn,
    RiskAssessmentOut,
    RiskIn,
    StatusIn,
    TripAiDraftOut,
    TripIn,
    TripOut,
    TripVersionOut,
    VersionIn,
)


async def own_row[Row: (Trip, TripVersion, RiskAssessment, TripAiDraft, TripConsentFile, Campus, RoleProfile, Learner)](
    auth: Authorized, model: type[Row], row_id: str, *, lock: bool = False
) -> Row:
    if "\x00" in row_id:
        raise not_found()
    stmt = select(model).where(model.id == row_id)
    here = service.managed(auth)
    versions = select(TripVersion.id).where(TripVersion.trip_id.in_(here))
    if model is Campus:
        stmt = stmt.where(Campus.id.in_(campuses_at(auth, service.MANAGE)))
    elif model is Trip:
        stmt = stmt.where(Trip.id.in_(here))
    elif model is TripVersion:
        stmt = stmt.where(TripVersion.id.in_(versions))
    elif model is TripConsentFile:
        stmt = stmt.where(TripConsentFile.trip_id.in_(here))
    for known in (RiskAssessment, TripAiDraft):
        if model is known:
            stmt = stmt.where(known.trip_version_id.in_(versions))
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    row = await auth.ctx.db.scalar(stmt)
    if row is None:
        raise not_found()
    return row


async def references(auth: Authorized, body: TripIn, current: Trip | None = None) -> None:
    await own_row(auth, Campus, body.campus_id)
    today = await tenant_today(auth)
    for row_id in [body.leader_staff_profile_id, *body.staff_staff_profile_ids]:
        profile = await own_row(auth, RoleProfile, row_id)
        if (
            profile.kind != "staff"
            or profile.status != "active"
            or profile.effective_from > today
            or (profile.effective_to is not None and profile.effective_to < today)
        ):
            raise not_found()
    # Learners of another campus stay when somebody with the right for both added them; new ones are of an own place.
    already = select(TripLearner.learner_id).where(TripLearner.trip_id == (current.id if current else None))
    known = set(await auth.ctx.db.scalars(already))
    for row_id in body.learner_ids:
        if row_id not in known and not await learner_within(auth, row_id, service.MANAGE):
            raise not_found()
    # A link that stays the same was checked when it was made; its source may have changed or gone since.
    if current is None or (current.occasion_kind, current.source_ref_id) != (body.occasion_kind, body.source_ref_id):
        await occasions.validate_source_link(auth, body.occasion_kind, body.source_ref_id)


async def links(auth: Authorized, row: Trip, body: TripIn) -> None:
    db = auth.ctx.db
    await db.execute(delete(TripStaff).where(TripStaff.trip_id == row.id))
    await db.execute(delete(TripLearner).where(TripLearner.trip_id == row.id))
    db.add_all(
        [
            TripStaff(tenant_id=row.tenant_id, trip_id=row.id, position=i, staff_profile_id=staff)
            for i, staff in enumerate(body.staff_staff_profile_ids)
        ]
    )
    db.add_all(
        [
            TripLearner(tenant_id=row.tenant_id, trip_id=row.id, position=i, learner_id=learner)
            for i, learner in enumerate(body.learner_ids)
        ]
    )


async def version(auth: Authorized, row: Trip, body: VersionIn) -> TripVersion:
    if row.current_version > 1 and body.change_summary is None:
        raise invalid_field("changeSummary")
    zone = await auth.ctx.db.scalar(
        select(Institution.time_zone)
        .join(Campus, Campus.institution_id == Institution.id)
        .where(Campus.id == row.campus_id)
    )
    if zone is None:
        raise not_found()
    tz = ZoneInfo(zone)
    plan = TripVersion(
        id=f"trip-version-{uuid4()}",
        tenant_id=row.tenant_id,
        trip_id=row.id,
        version=row.current_version,
        created_at=datetime.now(UTC),
        overnight=body.departs_at.astimezone(tz).date() != body.returns_at.astimezone(tz).date(),
        change_summary=body.change_summary if row.current_version > 1 else None,
        itinerary=[stop.model_dump(mode="json", by_alias=True) for stop in body.itinerary],
        **body.model_dump(exclude={"change_summary", "itinerary"}),
    )
    auth.ctx.db.add(plan)
    return plan


async def create(writer: Writer, body: CreateIn) -> TripOut:
    auth = writer.auth
    await references(auth, body.trip)
    now = datetime.now(UTC)
    row = Trip(
        id=f"trip-{uuid4()}",
        tenant_id=auth.ctx.tenant.tenant_id,
        current_version=1,
        status="planning",
        created_at=now,
        updated_at=now,
        **body.trip.model_dump(exclude={"staff_staff_profile_ids", "learner_ids"}),
    )
    auth.ctx.db.add(row)
    await auth.ctx.db.flush()
    await links(auth, row, body.trip)
    await version(auth, row, body.version)
    await writer.audit("trip", row.id, *(to_camel(name) for name in TripOut.model_fields))
    return await service.trip_out(auth, row)


async def patch(writer: Writer, row: Trip, body: TripIn) -> TripOut:
    if row.status not in ("planning", "open_for_consent"):
        raise conflict()
    await references(writer.auth, body, row)
    for name, value in body.model_dump(exclude={"staff_staff_profile_ids", "learner_ids"}).items():
        setattr(row, name, value)
    row.updated_at = datetime.now(UTC)
    await links(writer.auth, row, body)
    await writer.audit("trip", row.id, *(to_camel(name) for name in body.model_fields_set))
    return await service.trip_out(writer.auth, row)


async def add_version(writer: Writer, row: Trip, body: VersionIn) -> TripVersionOut:
    if row.status in ("running", "completed", "cancelled"):
        raise conflict()
    row.current_version += 1
    row.updated_at = datetime.now(UTC)
    if row.status == "confirmed":
        row.status = "open_for_consent"
    plan = await version(writer.auth, row, body)
    await writer.audit("tripVersion", plan.id, *(to_camel(name) for name in TripVersionOut.model_fields))
    return TripVersionOut.model_validate(plan, from_attributes=True)


async def status(writer: Writer, row: Trip, body: StatusIn) -> TripOut:
    transitions = {
        "open_consent": ("planning", "open_for_consent"),
        "confirm": ("open_for_consent", "confirmed"),
        "start": ("confirmed", "running"),
        "complete": ("running", "completed"),
    }
    if body.action == "cancel":
        if row.status in ("completed", "cancelled"):
            raise conflict()
        row.status = "cancelled"
    else:
        previous, next_status = transitions[body.action]
        if row.status != previous:
            raise conflict()
        if body.action == "open_consent":
            plan = await service.current_version(writer.auth, row)
            if (
                await writer.auth.ctx.db.scalar(
                    select(RiskAssessment.id)
                    .where(RiskAssessment.trip_version_id == plan.id, RiskAssessment.approved_at.is_not(None))
                    .limit(1)
                )
                is None
            ):
                raise conflict()
        if body.action in ("confirm", "start"):
            await readiness.require_ready(writer.auth, row, writer.staff_id)
        if body.action == "start" and not await journey_checks.departure_cleared(writer.auth, row):
            raise conflict()
        row.status = next_status
    row.updated_at = datetime.now(UTC)
    await writer.audit("trip", row.id, "status", "updatedAt")
    return await service.trip_out(writer.auth, row)


def assessment(
    auth: Authorized, version_id: str, hazards: list[dict[str, object]], draft_id: str | None
) -> RiskAssessment:
    row = RiskAssessment(
        id=f"risk-assessment-{uuid4()}",
        tenant_id=auth.ctx.tenant.tenant_id,
        trip_version_id=version_id,
        hazards=hazards,
        ai_draft_id=draft_id,
        approved_by_staff_profile_id=None,
        approved_at=None,
        created_at=datetime.now(UTC),
    )
    auth.ctx.db.add(row)
    return row


async def add_risk(writer: Writer, body: RiskIn) -> RiskAssessmentOut:
    trip = await own_row(writer.auth, Trip, body.trip_id, lock=True)
    plan = await service.current_version(writer.auth, trip)
    row = assessment(writer.auth, plan.id, [h.model_dump(mode="json", by_alias=True) for h in body.hazards], None)
    await writer.audit("riskAssessment", row.id, *(to_camel(name) for name in RiskAssessmentOut.model_fields))
    return RiskAssessmentOut.model_validate(row, from_attributes=True)


async def lock_version_trip(auth: Authorized, version_id: str) -> None:
    plan = await own_row(auth, TripVersion, version_id)
    await own_row(auth, Trip, plan.trip_id, lock=True)


async def approve(writer: Writer, row_id: str) -> RiskAssessmentOut:
    row = await own_row(writer.auth, RiskAssessment, row_id)
    await lock_version_trip(writer.auth, row.trip_version_id)
    row = await own_row(writer.auth, RiskAssessment, row_id, lock=True)
    if row.approved_at is not None:
        raise conflict()
    row.approved_at = datetime.now(UTC)
    row.approved_by_staff_profile_id = writer.staff_id
    await writer.audit("riskAssessment", row.id, "approvedAt", "approvedByStaffProfileId")
    return RiskAssessmentOut.model_validate(row, from_attributes=True)


async def pending_draft(writer: Writer, row_id: str) -> TripAiDraft:
    row = await own_row(writer.auth, TripAiDraft, row_id)
    await lock_version_trip(writer.auth, row.trip_version_id)
    row = await own_row(writer.auth, TripAiDraft, row_id, lock=True)
    if row.decision != "pending":
        raise conflict()
    return row


async def decide(writer: Writer, row: TripAiDraft, body: DecideIn) -> TripAiDraftOut:
    row.decision = body.decision
    row.decided_by_staff_profile_id = writer.staff_id
    row.decided_at = datetime.now(UTC)
    if row.decided_at < row.created_at:
        raise invalid_field("decidedAt")
    if body.decision != "rejected":
        hazards = (
            row.hazards if body.hazards is None else [h.model_dump(mode="json", by_alias=True) for h in body.hazards]
        )
        assessment(writer.auth, row.trip_version_id, hazards, row.id)
    await writer.audit("tripAiDraft", row.id, "decision", "hazards", "decidedAt", "decidedByStaffProfileId")
    return TripAiDraftOut.model_validate(row, from_attributes=True)
