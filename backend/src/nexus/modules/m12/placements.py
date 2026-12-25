"""Convert a reservation atomically. Original evidence stays on the linked application."""

from datetime import UTC, date, datetime

from sqlalchemy import select

from nexus.core.entitlements import ensure_module_enabled
from nexus.core.events import emit_event
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m02.service import audit, conflict, not_found
from nexus.modules.m12.models import AdmissionOffer, Application, Enquiry
from nexus.modules.m12.schemas import PlacementIn
from nexus.modules.m12.writes import MANAGE, lock_place
from nexus.modules.m13 import writes
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m13.schemas import DuplicateCheckIn, EnrolmentIn
from nexus.modules.m15.models import ClassGroup


async def convert(auth: Authorized, app: Application, campus: str | None, data: PlacementIn, today: date) -> None:
    db = auth.ctx.db
    person = await db.get_one(Person, app.applicant_person_id, with_for_update=True)
    if not person.date_of_birth or person.retention_state != "active":
        raise conflict("person", "Check the applicant")
    assert data.effective_from and data.learner_number
    writes._check_dates(person.date_of_birth, data.effective_from, today)
    await writes._check_number(auth, app.institution_id, data.learner_number)
    match = DuplicateCheckIn(legal_name=person.legal_name, date_of_birth=person.date_of_birth)
    if (await writes.find_matches(auth, match)).matches:
        raise conflict("person", "Check existing learner")
    now = datetime.now(UTC)
    profile = RoleProfile(
        id=new_id("rp"),
        tenant_id=app.tenant_id,
        person_id=person.id,
        institution_id=app.institution_id,
        campus_id=campus,
        kind="learner",
        effective_from=data.effective_from,
        status="active",
        created_at=now,
        updated_at=now,
    )
    db.add(profile)
    await db.flush()
    learner = Learner(
        id=new_id("lrn"),
        tenant_id=app.tenant_id,
        institution_id=app.institution_id,
        campus_id=campus,
        person_id=person.id,
        role_profile_id=profile.id,
        learner_number=data.learner_number,
        admission_date=data.effective_from,
        status="enrolled",
        custom_fields={},
        retention_state="active",
        created_at=now,
        updated_at=now,
    )
    db.add(learner)
    app.status = "enrolled"
    await db.flush()
    await audit(
        auth, "m13.learner.created", "learner", learner.id, ["personId", "learnerNumber", "campusId", "admissionDate"]
    )
    entry = EnrolmentIn(class_group_id=data.class_group_id, roll_number=None, effective_from=data.effective_from)
    app.enrolment_id = (await writes.enrol(auth, learner.id, entry)).id


async def withdraw(auth: Authorized, app: Application, group: ClassGroup, today: date) -> None:
    db = auth.ctx.db
    row = await db.get(Enrolment, app.enrolment_id, with_for_update=True) if app.enrolment_id else None
    if not row or row.status != "active" or row.class_group_id != group.id:
        raise conflict("offerId", "Placement changed")
    learner = await db.get_one(Learner, row.learner_id, with_for_update=True)
    if learner.person_id != app.applicant_person_id or not await allowed_at(
        auth, writes.MANAGE, app.institution_id, learner.campus_id
    ):
        raise not_found()
    now = datetime.now(UTC)
    row.status, row.effective_to, row.updated_at = "withdrawn", max(today, row.effective_from), now
    await audit(auth, "m13.enrolment.withdrawn", "enrolment", row.id, ["status", "effectiveTo"])
    other = select(Enrolment.id).where(
        Enrolment.learner_id == learner.id, Enrolment.status == "active", Enrolment.id != row.id
    )
    if not await db.scalar(other):
        profile = await db.get_one(RoleProfile, learner.role_profile_id, with_for_update=True)
        learner.status, learner.left_on, learner.updated_at = "withdrawn", row.effective_to, now
        profile.status, profile.effective_to, profile.updated_at = "inactive", row.effective_to, now
        await audit(auth, "m13.learner.withdrawn", "learner", learner.id, ["status", "leftOn", "roleProfileId"])


async def place(auth: Authorized, identity: str, data: PlacementIn) -> str:
    db = auth.ctx.db
    app = await db.get(Application, identity, with_for_update=True)
    if not app:
        raise not_found()
    enquiry = await db.get(Enquiry, app.enquiry_id) if app.enquiry_id else None
    campus = enquiry.campus_id if enquiry else None
    today = await lock_place(auth, app.institution_id, campus)
    offer = await db.get(AdmissionOffer, data.offer_id, with_for_update=True)
    group = await db.get(ClassGroup, data.class_group_id, with_for_update=True)
    if (
        not offer
        or offer.application_id != app.id
        or offer.class_group_id != data.class_group_id
        or not group
        or group.institution_id != app.institution_id
        or group.program_id != app.program_id
        or group.academic_year_id != app.academic_year_id
    ):
        raise not_found()
    campus = group.campus_id or campus
    if not await allowed_at(auth, MANAGE, app.institution_id, campus):
        raise not_found()
    if (
        offer.status != "accepted"
        or app.status not in {"accepted", "enrolled"}
        or (data.action == "enrol" and app.status != "accepted")
    ):
        raise conflict("offerId", "Check placement status")
    if data.action == "enrol" or app.status == "enrolled":
        await ensure_module_enabled(db, app.tenant_id, "M13")
        if not await allowed_at(auth, writes.MANAGE, app.institution_id, campus):
            raise not_found()
    if data.action == "enrol":
        await convert(auth, app, campus, data, today)
    else:
        if app.status == "enrolled":
            await withdraw(auth, app, group, today)
        app.status, app.decided_at = "withdrawn", None
        offer.status, offer.responded_at = "revoked", None
    app.updated_at = datetime.now(UTC)
    await db.flush()
    action = "m12.placement." + data.action
    await audit(auth, action, "application", app.id, ["status", "enrolmentId", "offerId", "confirmed"])
    await emit_event(
        db,
        auth.ctx.tenant,
        event_type=action,
        actor_id=auth.ctx.user_id,
        correlation_id=app.id,
        payload={
            "applicationId": app.id,
            "classGroupId": group.id,
            "offerId": offer.id,
            "enrolmentId": app.enrolment_id,
        },
    )
    return app.id
