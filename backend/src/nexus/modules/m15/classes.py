"""Class groups and the subjects taught in them, with their teachers (NEX-791). The caller owns the transaction."""

from collections.abc import Sequence
from datetime import UTC, datetime

from sqlalchemy import Date, Select, cast, func, or_, select, text
from sqlalchemy.exc import IntegrityError

from nexus.core.errors import ApiError
from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import AcademicCalendar, Institution
from nexus.modules.m01.places import allowed_at, in_places
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m15.models import ClassGroup, Subject, SubjectOffering
from nexus.modules.m15.schemas import (
    ClassGroupIn,
    ClassGroupOut,
    GroupCopyIn,
    GroupCopyOut,
    OfferingFields,
    OfferingsIn,
    OfferingsOut,
    OfferingUpdateIn,
    SubjectOfferingOut,
    TeacherOut,
)
from nexus.modules.m15.service import MANAGE, institution_for_group, invalid
from nexus.modules.m15.writes import audit, conflict

DUPLICATE = "A class group with this code already exists for this academic year"


def _not_found() -> ApiError:
    return ApiError(404, "not_found", "Not found.")


def _current_staff() -> Select[str, str, str, str | None]:
    """Staff who work here today, by the date of their institution."""
    today = cast(func.timezone(Institution.time_zone, func.now()), Date)
    return (
        select(
            RoleProfile.id.label("staff_profile_id"),
            Person.legal_name.label("name"),
            RoleProfile.institution_id,
            RoleProfile.campus_id,
        )
        .join(Person, Person.id == RoleProfile.person_id)
        .join(Institution, Institution.id == RoleProfile.institution_id)
        .where(
            RoleProfile.kind == "staff",
            RoleProfile.status == "active",
            or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= today),
        )
    )


async def teacher_page(auth: Authorized, page: PageQuery) -> Page[TeacherOut]:
    """Staff who can be given a class, only for the places where the caller manages the structure."""
    statement = _current_staff().where(in_places(auth, MANAGE, RoleProfile.institution_id, RoleProfile.campus_id))
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.subquery()))).scalar_one()
    ordered = statement.order_by(Person.legal_name, RoleProfile.id)
    rows = (await db.execute(ordered.limit(page.page_size).offset(page.offset))).all()
    return Page.of([TeacherOut.model_validate(row, from_attributes=True) for row in rows], total, page)


async def _check_staff(auth: Authorized, institution_id: str, wanted: Sequence[str], path: str) -> None:
    if not wanted:
        return
    current = _current_staff().where(RoleProfile.institution_id == institution_id, RoleProfile.id.in_(wanted))
    found = {row.staff_profile_id for row in await auth.ctx.db.execute(current)}
    if set(wanted) - found:
        raise invalid(path, "Not a current staff member of this institution")


async def update_group(auth: Authorized, group_id: str, data: ClassGroupIn) -> ClassGroupOut:
    db = auth.ctx.db
    row = await _locked_group(auth, group_id)
    if row is None:
        raise _not_found()
    if data.academic_year_id != row.academic_year_id:
        raise invalid("academicYearId", "A class group stays in its academic year")
    if data.program_id != row.program_id:
        raise invalid("programId", "A class group stays in its program")
    await institution_for_group(auth, data, row.homeroom_staff_profile_id)
    if data.year_level_id != row.year_level_id:
        learners = await db.execute(text("SELECT 1 FROM enrolments WHERE class_group_id = :id LIMIT 1"), {"id": row.id})
        if learners.first() is not None:
            raise conflict("yearLevelId", "The class group has learners in its year level")
    fields = data.model_dump(exclude={"academic_year_id", "program_id"})
    try:
        async with db.begin_nested():
            for name, value in fields.items():
                setattr(row, name, value)
            row.updated_at = max(datetime.now(UTC), row.created_at)
    except IntegrityError:
        raise conflict("code", DUPLICATE) from None
    hidden = {"academic_year_id", "program_id"}
    await audit(
        auth, "m15.classGroup.updated", "classGroup", row.id, list(data.model_dump(by_alias=True, exclude=hidden))
    )
    return ClassGroupOut.model_validate(row, from_attributes=True)


async def copy_groups(auth: Authorized, data: GroupCopyIn) -> GroupCopyOut:
    """Class groups into another year, without learners and teachers; all of them or none."""
    db, now = auth.ctx.db, datetime.now(UTC)
    institution = await db.scalar(
        select(AcademicCalendar.institution_id).where(AcademicCalendar.id == data.academic_year_id)
    )
    if institution is None:
        raise invalid("academicYearId", "Academic year does not belong to this tenant")
    rows = await db.scalars(select(ClassGroup).where(ClassGroup.id.in_(data.class_group_ids)))
    known = {row.id: row for row in rows}
    codes = await db.scalars(select(ClassGroup.code).where(ClassGroup.academic_year_id == data.academic_year_id))
    taken = {code.lower() for code in codes}
    for index, group_id in enumerate(data.class_group_ids):
        path, row = f"classGroupIds.{index}", known.get(group_id)
        if row is None or row.institution_id != institution:
            raise invalid(path, "Class group does not belong to the institution of the academic year")
        if not await allowed_at(auth, MANAGE, institution, row.campus_id):
            raise invalid(path, "Class group does not belong to your place")
        if row.code.lower() in taken:
            raise conflict(path, DUPLICATE)
        taken.add(row.code.lower())
    stamps = {"tenant_id": auth.ctx.tenant.tenant_id, "created_at": now, "updated_at": now}
    copies = {
        row_id: ClassGroup(
            id=new_id("clg"),
            institution_id=institution,
            academic_year_id=data.academic_year_id,
            homeroom_staff_profile_id=None,
            **{
                name: getattr(known[row_id], name)
                for name in ("campus_id", "program_id", "year_level_id", "kind", "code", "name", "capacity")
            },
            **stamps,
        )
        for row_id in data.class_group_ids
    }
    offerings: dict[tuple[str, str], SubjectOffering] = {}
    if data.with_subjects:
        taught = await db.scalars(
            select(SubjectOffering)
            .join(Subject, Subject.id == SubjectOffering.subject_id)
            .where(SubjectOffering.class_group_id.in_(data.class_group_ids), Subject.active)
            .order_by(SubjectOffering.id)
        )
        for old in taught:  # terms belong to the old year, so a subject is copied once, for the whole year
            offerings.setdefault(
                (old.class_group_id, old.subject_id),
                SubjectOffering(
                    id=new_id("off"),
                    academic_year_id=data.academic_year_id,
                    period_id=None,
                    class_group_id=copies[old.class_group_id].id,
                    subject_id=old.subject_id,
                    staff_profile_ids=[],
                    weekly_periods=old.weekly_periods,
                    **stamps,
                ),
            )
    try:
        async with db.begin_nested():
            db.add_all(copies.values())
            await db.flush()
            db.add_all(offerings.values())
    except IntegrityError:  # another request took a code after the check
        raise conflict("classGroupIds", DUPLICATE) from None
    fields = ["classGroups", "subjectOfferings"] if data.with_subjects else ["classGroups"]
    await audit(auth, "m15.classGroup.copied", "academicCalendar", data.academic_year_id, fields)
    return GroupCopyOut(
        class_groups=[ClassGroupOut.model_validate(row, from_attributes=True) for row in copies.values()],
        subject_offerings=[SubjectOfferingOut.model_validate(row, from_attributes=True) for row in offerings.values()],
    )


async def _locked_group(auth: Authorized, group_id: str) -> ClassGroup | None:
    """The class group, locked, if the caller manages the structure where it is; else `None`."""
    row = await auth.ctx.db.scalar(select(ClassGroup).where(ClassGroup.id == group_id).with_for_update())
    if row is None or not await allowed_at(auth, MANAGE, row.institution_id, row.campus_id):
        return None
    return row


def _overlaps(one: str | None, other: str | None) -> bool:
    """Two parts of a year; `None` is the whole year."""
    return one is None or other is None or one == other


async def _check_period(auth: Authorized, group: ClassGroup, data: OfferingFields, path: str) -> None:
    if data.period_id is None:
        return
    periods = await auth.ctx.db.scalar(
        select(AcademicCalendar.periods).where(AcademicCalendar.id == group.academic_year_id)
    )
    if data.period_id not in {period["id"] for period in periods or []}:
        raise invalid(path, "Period does not belong to the academic year")


async def add_offerings(auth: Authorized, data: OfferingsIn) -> OfferingsOut:
    """Subjects of one class group; all of them or none."""
    db, now = auth.ctx.db, datetime.now(UTC)
    group = await _locked_group(auth, data.class_group_id)
    if group is None:
        raise invalid("classGroupId", "Class group does not belong to your place")
    subjects = set(
        await db.scalars(select(Subject.id).where(Subject.institution_id == group.institution_id, Subject.active))
    )
    taught = await db.scalars(select(SubjectOffering).where(SubjectOffering.class_group_id == group.id))
    there = [(row.subject_id, row.period_id) for row in taught]
    rows = []
    for index, offering in enumerate(data.offerings):
        path = f"offerings.{index}"
        if offering.subject_id not in subjects:
            raise invalid(f"{path}.subjectId", "Not a subject in use at this institution")
        await _check_period(auth, group, offering, f"{path}.periodId")
        await _check_staff(auth, group.institution_id, offering.staff_profile_ids, f"{path}.staffProfileIds")
        if any(offering.subject_id == s and _overlaps(offering.period_id, p) for s, p in there):
            raise conflict(f"{path}.subjectId", "The class group already has this subject then")
        there.append((offering.subject_id, offering.period_id))
        rows.append(
            SubjectOffering(
                id=new_id("off"),
                tenant_id=auth.ctx.tenant.tenant_id,
                academic_year_id=group.academic_year_id,
                class_group_id=group.id,
                created_at=now,
                updated_at=now,
                **offering.model_dump(),
            )
        )
    db.add_all(rows)
    await db.flush()
    fields = ["classGroupId", "subjectId", "periodId", "staffProfileIds", "weeklyPeriods"]
    for row in rows:
        await audit(auth, "m15.subjectOffering.created", "subjectOffering", row.id, fields)
    return OfferingsOut(
        subject_offerings=[SubjectOfferingOut.model_validate(row, from_attributes=True) for row in rows]
    )


async def _offering(auth: Authorized, offering_id: str) -> tuple[SubjectOffering, ClassGroup]:
    row = await auth.ctx.db.scalar(select(SubjectOffering).where(SubjectOffering.id == offering_id))
    group = None if row is None else await _locked_group(auth, row.class_group_id)
    if row is None or group is None:
        raise _not_found()
    return row, group


async def update_offering(auth: Authorized, offering_id: str, data: OfferingUpdateIn) -> SubjectOfferingOut:
    db = auth.ctx.db
    row, group = await _offering(auth, offering_id)
    await _check_period(auth, group, data, "periodId")
    # A teacher who has left may stay on the record of the class, but not be added.
    added = [staff for staff in data.staff_profile_ids if staff not in row.staff_profile_ids]
    await _check_staff(auth, group.institution_id, added, "staffProfileIds")
    others = await db.scalars(
        select(SubjectOffering.period_id).where(
            SubjectOffering.class_group_id == group.id,
            SubjectOffering.subject_id == row.subject_id,
            SubjectOffering.id != row.id,
        )
    )
    if any(_overlaps(data.period_id, period) for period in others):
        raise conflict("periodId", "The class group already has this subject then")
    for name, value in data.model_dump().items():
        setattr(row, name, value)
    row.updated_at = max(datetime.now(UTC), row.created_at)
    await db.flush()
    fields = list(data.model_dump(by_alias=True))
    await audit(auth, "m15.subjectOffering.updated", "subjectOffering", row.id, fields)
    return SubjectOfferingOut.model_validate(row, from_attributes=True)


async def remove_offering(auth: Authorized, offering_id: str) -> None:
    """Only while nothing (timetable, marks, courses, plans) uses it: the foreign keys keep the rest."""
    row, _ = await _offering(auth, offering_id)
    try:
        async with auth.ctx.db.begin_nested():
            await auth.ctx.db.delete(row)
    except IntegrityError:
        raise conflict("subjectOfferingId", "The subject of this class is in use") from None
    await audit(auth, "m15.subjectOffering.removed", "subjectOffering", offering_id, ["subjectId"])
