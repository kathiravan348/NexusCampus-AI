"""M12. A decision holds the institution lock before it counts places or assigns a queue number."""

from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import func, or_, select

from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import AcademicCalendar, Institution
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.models import Person
from nexus.modules.m02.service import audit, conflict, invalid, not_found
from nexus.modules.m08.models import FormDefinition
from nexus.modules.m12.models import AdmissionOffer, Application, Enquiry, WaitlistEntry
from nexus.modules.m12.schemas import ApplyIn, DecisionIn
from nexus.modules.m13.models import Enrolment
from nexus.modules.m15.models import ClassGroup, Program

MANAGE = "m12.admissions.manage"


async def lock_place(auth: Authorized, institution_id: str, campus_id: str | None) -> date:
    if not await allowed_at(auth, MANAGE, institution_id, campus_id):
        raise not_found()
    place = await auth.ctx.db.get(Institution, institution_id, with_for_update=True)
    if not place:
        raise not_found()
    return datetime.now(UTC).astimezone(ZoneInfo(place.time_zone)).date()


async def apply(auth: Authorized, data: ApplyIn) -> str:
    db = auth.ctx.db
    enquiry = await db.get(Enquiry, data.enquiry_id, with_for_update=True)
    if not enquiry:
        raise not_found()
    ins = enquiry.institution_id
    today = await lock_place(auth, ins, enquiry.campus_id)
    if enquiry.status in {"lost", "applied"} or await db.scalar(
        select(Application.id).where(Application.enquiry_id == enquiry.id)
    ):
        raise conflict("enquiryId", "Already converted or closed")
    program = await db.get(Program, data.program_id)
    year = await db.get(AcademicCalendar, data.academic_year_id)
    if bool(data.form_id) == bool(data.form_name):
        raise invalid("formId", "Choose a published form or name the first form")
    form = await db.get(FormDefinition, data.form_id) if data.form_id else None
    if (
        not program
        or not program.active
        or program.institution_id != ins
        or enquiry.program_id not in (None, program.id)
    ):
        raise invalid("programId", "Choose the enquiry's programme")
    if not year or year.institution_id != ins:
        raise invalid("academicYearId", "Choose a year at this institution")
    if data.form_name:
        existing = select(FormDefinition.id).where(FormDefinition.entity == "application", FormDefinition.published)
        if await db.scalar(existing.limit(1)):
            raise conflict("formId", "A form is already available")
        form = FormDefinition(
            id=new_id("frm"),
            tenant_id=auth.ctx.tenant.tenant_id,
            entity="application",
            name=data.form_name,
            field_keys=["applicationNumber", "dateOfBirth"],
            public=False,
            published=True,
        )
        db.add(form)
        await db.flush()
        await audit(auth, "m12.application.formCreated", "formDefinition", form.id, ["name", "fieldKeys"])
    if not form or form.entity != "application" or not form.published:
        raise invalid("formId", "Choose a published application form")
    born = data.date_of_birth
    if born > today or born < date(1900, 1, 1):
        raise invalid("dateOfBirth", "Invalid date of birth")
    taken = select(Application.id).where(
        Application.institution_id == ins, func.lower(Application.application_number) == data.application_number.lower()
    )
    if await db.scalar(taken.limit(1)):
        raise conflict("applicationNumber", "Application number in use")
    same = select(Person.id).where(
        Person.date_of_birth == born, func.lower(Person.legal_name) == enquiry.learner_name.lower()
    )
    if await db.scalar(same.limit(1)):
        raise conflict("dateOfBirth", "Review possible duplicate before continuing")
    tenant = auth.ctx.tenant.tenant_id
    now = datetime.now(UTC)
    age = today.year - born.year - ((today.month, today.day) < (born.month, born.day))
    person = Person(
        id=new_id("per"),
        tenant_id=tenant,
        legal_name=enquiry.learner_name,
        date_of_birth=born,
        is_minor=age < 18,
        retention_state="active",
    )
    db.add(person)
    await db.flush()
    row = Application(
        id=new_id("app"),
        tenant_id=tenant,
        institution_id=ins,
        enquiry_id=enquiry.id,
        application_number=data.application_number,
        form_id=form.id,
        academic_year_id=year.id,
        program_id=program.id,
        applicant_person_id=person.id,
        guardian_person_ids=[],
        answers={},
        document_ids=[],
        status="submitted",
        submitted_at=now,
        created_at=now,
        updated_at=now,
    )
    db.add(row)
    enquiry.status = "applied"
    enquiry.updated_at = now
    await db.flush()
    await audit(auth, "m12.application.submitted", "application", row.id, list(data.model_dump(by_alias=True)))
    return row.id


async def reservations(auth: Authorized, group_id: str, today: date) -> int:
    query = (
        select(func.count())
        .select_from(AdmissionOffer)
        .join(Application, Application.id == AdmissionOffer.application_id)
        .where(
            AdmissionOffer.class_group_id == group_id,
            Application.status != "enrolled",
            or_(
                AdmissionOffer.status == "accepted",
                (AdmissionOffer.status == "open") & (AdmissionOffer.expires_on >= today),
            ),
        )
    )
    return await auth.ctx.db.scalar(query) or 0


async def offer(
    auth: Authorized, app: Application, data: DecisionIn, today: date, now: datetime, campus: str | None
) -> str:
    db = auth.ctx.db
    group = await db.get(ClassGroup, data.class_group_id, with_for_update=True)
    if (
        not group
        or group.institution_id != app.institution_id
        or group.program_id != app.program_id
        or group.academic_year_id != app.academic_year_id
        or (app.year_level_id and app.year_level_id != group.year_level_id)
        or (campus and group.campus_id and campus != group.campus_id)
        or not await allowed_at(auth, MANAGE, group.institution_id, group.campus_id or campus)
    ):
        raise not_found()
    if not data.expires_on or data.expires_on < today:
        raise invalid("expiresOn", "Offer must not already be expired")
    if group.capacity is not None:
        occupied = await db.scalar(
            select(func.count()).where(Enrolment.class_group_id == group.id, Enrolment.status == "active")
        )
        reserved = await reservations(auth, group.id, today)
        if (occupied or 0) + (reserved or 0) >= group.capacity:
            raise conflict("classGroupId", "Class full")
    row = AdmissionOffer(
        id=new_id("off"),
        tenant_id=app.tenant_id,
        application_id=app.id,
        class_group_id=group.id,
        expires_on=data.expires_on,
        status="open",
        created_at=now,
    )
    db.add(row)
    app.status = "offered"
    return row.id


async def decide(auth: Authorized, identity: str, data: DecisionIn) -> str:
    db = auth.ctx.db
    app = await db.get(Application, identity, with_for_update=True)
    if not app:
        raise not_found()
    enquiry = await db.get(Enquiry, app.enquiry_id) if app.enquiry_id else None
    campus = enquiry.campus_id if enquiry else None
    today = await lock_place(auth, app.institution_id, campus)
    now = datetime.now(UTC)
    pending = app.status in {"submitted", "under_review", "test_scheduled"}
    if data.action == "waitlist" and pending:
        last = await db.scalar(
            select(func.max(WaitlistEntry.position)).where(WaitlistEntry.program_id == app.program_id)
        )
        entry = WaitlistEntry(
            id=new_id("wait"),
            tenant_id=app.tenant_id,
            application_id=app.id,
            program_id=app.program_id,
            position=(last or 0) + 1,
            added_at=now,
        )
        db.add(entry)
        app.status = "waitlisted"
        saved = entry.id
    elif data.action == "offer" and (pending or app.status == "waitlisted"):
        saved = await offer(auth, app, data, today, now, campus)
    elif data.offer_id and app.status == "offered":
        row = await db.get(AdmissionOffer, data.offer_id, with_for_update=True)
        if not row or row.application_id != app.id:
            raise not_found()
        if row.class_group_id:
            group = await db.get(ClassGroup, row.class_group_id)
            if not group or not await allowed_at(auth, MANAGE, group.institution_id, group.campus_id or campus):
                raise not_found()
        if row.status != "open" or (data.action == "expire") != (row.expires_on < today):
            raise conflict("offerId", "Check offer status and expiry")
        row.status = {"expire": "expired", "accept": "accepted", "decline": "declined"}[data.action]
        row.responded_at = None if data.action == "expire" else now
        app.status = {"expire": "under_review", "accept": "accepted", "decline": "withdrawn"}[data.action]
        saved = row.id
    else:
        raise conflict("action", "Decision no longer available")
    app.decided_at = None if app.status in {"withdrawn", "under_review"} else now
    app.updated_at = now
    await db.flush()
    await audit(
        auth,
        "m12.application." + data.action,
        "application",
        app.id,
        ["status", "decidedAt", *data.model_dump(by_alias=True, exclude_none=True)],
    )
    return saved
