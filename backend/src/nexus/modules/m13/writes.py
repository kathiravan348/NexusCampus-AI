"""Learners are created, corrected and enrolled (NEX-793). The caller owns the transaction.

Every write holds a lock on the institution, so a number, a roll number or the last place that was free is still free
when it is saved. Audit rows carry field names only (V-7)."""

from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import func, select

from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import AcademicCalendar, Campus, Institution
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m02.service import READ_RESTRICTED, audit, not_found
from nexus.modules.m12.writes import reservations
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m13.schemas import (
    DuplicateCheckIn,
    EnrolmentIn,
    EnrolmentOut,
    LearnerIn,
    LearnerMatchesOut,
    LearnerMatchOut,
    LearnerUpdateIn,
)
from nexus.modules.m15.models import ClassGroup
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict

MANAGE = "m13.learner.manage"
ADULT = 18
OLDEST = date(1900, 1, 1)
CONTACT = {"date_of_birth": "dateOfBirth", "email": "email", "phone": "phone"}


def _name_parts(name: str) -> set[str]:
    return set(name.casefold().replace(".", " ").replace(",", " ").split())


def same_name(one: str, other: str) -> bool:
    """The same parts in any order, or one name within the other (a missing middle name)."""
    a, b = _name_parts(one), _name_parts(other)
    return bool(a) and bool(b) and (a <= b or b <= a)


async def find_matches(auth: Authorized, data: DuplicateCheckIn) -> LearnerMatchesOut:
    """Learners born on the same day with the same name, wherever in the tenant they are."""
    rows = await auth.ctx.db.execute(
        select(Learner.id, Learner.learner_number, Learner.status, Person.legal_name)
        .join(Person, Person.id == Learner.person_id)
        .where(Person.date_of_birth == data.date_of_birth)
        .order_by(Learner.id)
    )
    return LearnerMatchesOut(
        matches=[
            LearnerMatchOut(
                learner_id=row.id, name=row.legal_name, learner_number=row.learner_number, status=row.status
            )
            for row in rows
            if same_name(row.legal_name, data.legal_name)
        ]
    )


async def _lock_place(auth: Authorized, institution_id: str) -> Institution:
    row = await auth.ctx.db.scalar(select(Institution).where(Institution.id == institution_id).with_for_update())
    if row is None:
        raise invalid("institutionId", "Institution does not belong to this tenant")
    return row


def _today(institution: Institution) -> date:
    return datetime.now(UTC).astimezone(ZoneInfo(institution.time_zone)).date()


def _is_minor(born: date, today: date) -> bool:
    return today.year - born.year - ((today.month, today.day) < (born.month, born.day)) < ADULT


async def _check_campus(auth: Authorized, institution_id: str, campus_id: str | None) -> None:
    if campus_id is not None:
        own = select(Campus.id).where(Campus.id == campus_id, Campus.institution_id == institution_id)
        if await auth.ctx.db.scalar(own) is None:
            raise invalid("campusId", "Campus does not belong to the institution")
    if not await allowed_at(auth, MANAGE, institution_id, campus_id):
        raise invalid("campusId", "This is not your place")


async def _check_number(auth: Authorized, institution_id: str, number: str, own_id: str = "") -> None:
    taken = select(Learner.id).where(
        Learner.institution_id == institution_id,
        func.lower(Learner.learner_number) == number.lower(),
        Learner.id != own_id,
    )
    if await auth.ctx.db.scalar(taken.limit(1)) is not None:
        raise conflict("learnerNumber", "This number already exists in the institution")


def _check_dates(born: date | None, admission: date, today: date) -> None:
    if born is not None and not OLDEST <= born <= today:
        raise invalid("dateOfBirth", "Not a possible date of birth")
    if admission < (born or OLDEST):
        raise invalid("admissionDate", "Admission is before the date of birth")


async def create_learner(auth: Authorized, data: LearnerIn) -> tuple[Learner, EnrolmentOut | None]:
    db = auth.ctx.db
    institution = await _lock_place(auth, data.institution_id)
    await _check_campus(auth, institution.id, data.campus_id)
    today = _today(institution)
    _check_dates(data.date_of_birth, data.admission_date, today)
    await _check_number(auth, institution.id, data.learner_number)
    if not data.is_another_person:
        same = DuplicateCheckIn(legal_name=data.legal_name, date_of_birth=data.date_of_birth)
        if (await find_matches(auth, same)).matches:
            raise conflict("person", "A learner with this name and date of birth exists")

    now, tenant = datetime.now(UTC), auth.ctx.tenant.tenant_id
    stamps = {"tenant_id": tenant, "created_at": now, "updated_at": now}
    person = Person(
        id=new_id("per"),
        legal_name=data.legal_name,
        preferred_name=data.preferred_name,
        date_of_birth=data.date_of_birth,
        is_minor=_is_minor(data.date_of_birth, today),
        email=data.email,
        phone=data.phone,
        retention_state="active",
        **stamps,
    )
    db.add(person)
    await db.flush()
    profile = RoleProfile(
        id=new_id("rp"),
        person_id=person.id,
        institution_id=institution.id,
        campus_id=data.campus_id,
        kind="learner",
        effective_from=data.admission_date,
        status="active",
        **stamps,
    )
    db.add(profile)
    await db.flush()
    learner = Learner(
        id=new_id("lrn"),
        institution_id=institution.id,
        campus_id=data.campus_id,
        person_id=person.id,
        role_profile_id=profile.id,
        learner_number=data.learner_number,
        admission_date=data.admission_date,
        status="enrolled",
        custom_fields={},
        retention_state="active",
        **stamps,
    )
    db.add(learner)
    await db.flush()
    given = [name for column, name in CONTACT.items() if getattr(data, column) is not None]
    fields = ["legalName", "preferredName", *given, "campusId", "learnerNumber", "admissionDate"]
    await audit(auth, "m13.learner.created", "learner", learner.id, fields)
    enrolment = await _enrol(auth, learner, data.enrolment, "enrolment.") if data.enrolment else None
    return learner, enrolment


async def _own_learner(auth: Authorized, learner_id: str) -> tuple[Learner, Institution]:
    """The learner under the lock of the institution; another place than the caller's answers `404`."""
    db = auth.ctx.db
    place = await db.scalar(select(Learner.institution_id).where(Learner.id == learner_id))
    if place is None:
        raise not_found()
    institution = await _lock_place(auth, place)
    learner = await db.scalar(select(Learner).where(Learner.id == learner_id).with_for_update())
    if learner is None or not await allowed_at(auth, MANAGE, place, learner.campus_id):
        raise not_found()
    return learner, institution


async def update_learner(auth: Authorized, learner_id: str, data: LearnerUpdateIn) -> Learner:
    db = auth.ctx.db
    learner, institution = await _own_learner(auth, learner_id)
    person = await db.get_one(Person, learner.person_id, with_for_update=True)
    if learner.retention_state != "active":
        raise conflict("retentionState", "This record is archived")
    if data.campus_id != learner.campus_id:
        await _check_campus(auth, institution.id, data.campus_id)
    sent = {column for column in CONTACT if column in data.model_fields_set}
    if (
        sent
        and person.is_minor
        and not await allowed_at(auth, READ_RESTRICTED, learner.institution_id, learner.campus_id)
    ):
        raise invalid(CONTACT[min(sent)], "You may not see or change this field of a child")
    if "date_of_birth" in sent and data.date_of_birth is None:
        raise invalid("dateOfBirth", "The date of birth is needed")
    today = _today(institution)
    # A hidden date of birth is not compared: the answer would tell something about it.
    _check_dates(data.date_of_birth if "date_of_birth" in sent else None, data.admission_date, today)
    if learner.left_on is not None and data.admission_date > learner.left_on:
        raise invalid("admissionDate", "Admission is after the last day")
    first = await db.scalar(select(func.min(Enrolment.effective_from)).where(Enrolment.learner_id == learner.id))
    if first is not None and data.admission_date > max(first, learner.admission_date):
        raise invalid("admissionDate", "The learner was in a class before this day")
    await _check_number(auth, institution.id, data.learner_number, learner.id)

    now = datetime.now(UTC)
    changed: list[str] = []
    admitted = learner.admission_date
    for row, names in (
        (person, ["legal_name", "preferred_name", *sorted(sent)]),
        (learner, ["campus_id", "learner_number", "admission_date"]),
    ):
        for name in names:
            if getattr(row, name) != getattr(data, name):
                setattr(row, name, getattr(data, name))
                head, *tail = name.split("_")
                changed.append(head + "".join(part.title() for part in tail))
    if not changed:
        return learner
    if person.date_of_birth is not None:
        person.is_minor = _is_minor(person.date_of_birth, today)
    person.updated_at = max(now, person.updated_at)
    learner.updated_at = max(now, learner.updated_at)
    if {"campusId", "admissionDate"} & set(changed):
        profile = await db.get_one(RoleProfile, learner.role_profile_id)
        profile.campus_id, profile.updated_at = learner.campus_id, max(now, profile.updated_at)
        if profile.effective_from == admitted:  # the profile began with the admission, so it follows a correction
            profile.effective_from = learner.admission_date
    await db.flush()
    await audit(auth, "m13.learner.updated", "learner", learner.id, changed)
    return learner


async def enrol(auth: Authorized, learner_id: str, data: EnrolmentIn) -> EnrolmentOut:
    learner, _ = await _own_learner(auth, learner_id)
    return await _enrol(auth, learner, data, "")


async def _enrol(auth: Authorized, learner: Learner, data: EnrolmentIn, at: str) -> EnrolmentOut:
    """`at` is the path of the enrolment inside the request body."""
    db = auth.ctx.db
    if learner.status not in ("enrolled", "on_leave"):
        raise conflict("status", "The learner has left")
    group = await db.scalar(
        select(ClassGroup)
        .where(ClassGroup.id == data.class_group_id, ClassGroup.institution_id == learner.institution_id)
        .with_for_update()
    )
    if group is None or not await allowed_at(auth, MANAGE, group.institution_id, group.campus_id or learner.campus_id):
        raise invalid(at + "classGroupId", "Class group does not belong to the learner's institution")
    year = await db.get_one(AcademicCalendar, group.academic_year_id)
    if not max(year.starts_on, learner.admission_date) <= data.effective_from <= year.ends_on:
        raise invalid(at + "effectiveFrom", "The day is outside the academic year or before admission")
    active = select(Enrolment.id).where(Enrolment.status == "active").limit(1)
    if await db.scalar(
        active.where(
            Enrolment.learner_id == learner.id,
            Enrolment.program_id == group.program_id,
            Enrolment.academic_year_id == group.academic_year_id,
        )
    ):
        raise conflict(at + "classGroupId", "The learner is already in a class of this program and year")
    in_group = Enrolment.class_group_id == group.id
    if group.capacity is not None:
        size = await db.scalar(select(func.count()).where(Enrolment.status == "active", in_group))
        today = _today(await db.get_one(Institution, group.institution_id))
        if (size or 0) + await reservations(auth, group.id, today) >= group.capacity:
            raise conflict(at + "capacity", "The class group is full")
    if data.roll_number is not None and await db.scalar(
        active.where(in_group, func.lower(Enrolment.roll_number) == data.roll_number.lower())
    ):
        raise conflict(at + "rollNumber", "This roll number is in use in the class group")
    now = datetime.now(UTC)
    row = Enrolment(
        id=new_id("enr"),
        tenant_id=auth.ctx.tenant.tenant_id,
        learner_id=learner.id,
        academic_year_id=group.academic_year_id,
        program_id=group.program_id,
        year_level_id=group.year_level_id,
        class_group_id=group.id,
        roll_number=data.roll_number,
        status="active",
        effective_from=data.effective_from,
        created_at=now,
        updated_at=now,
    )
    db.add(row)
    await db.flush()
    fields = ["learnerId", "classGroupId", "rollNumber", "effectiveFrom"]
    await audit(auth, "m13.enrolment.created", "enrolment", row.id, fields)
    return EnrolmentOut.model_validate(row, from_attributes=True)
