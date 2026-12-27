"""OneRoster 1.2: where each kind of record comes from and how it looks (M75, D293)."""

from datetime import UTC, datetime
from typing import Any

from sqlalchemy import String, func, literal, or_, select, union_all

from nexus.core.school_day import day_at
from nexus.modules.m01.models import AcademicCalendar, Institution
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m15.models import ClassGroup, Subject, SubjectOffering

PATH = "/ims/oneroster/rostering/v1p2"


def time_of(value: datetime) -> str:
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def ref(kind: str, row_id: str) -> dict[str, str]:
    plural = {"org": "orgs", "course": "courses", "class": "classes", "academicSession": "academicSessions"}
    return {"href": f"/api/v1{PATH}/{plural.get(kind, 'users')}/{row_id}", "sourcedId": row_id, "type": kind}


def base(row: Any) -> dict[str, Any]:
    return {"sourcedId": row.id, "status": "active", "dateLastModified": time_of(row.updated_at)}


ORGS = select(Institution.id, Institution.updated_at, Institution.name)
SESSIONS = select(
    AcademicCalendar.id,
    AcademicCalendar.updated_at,
    AcademicCalendar.academic_year,
    AcademicCalendar.starts_on,
    AcademicCalendar.ends_on,
)
COURSES = select(Subject.id, Subject.updated_at, Subject.name, Subject.code, Subject.institution_id).where(
    Subject.active
)
CLASSES = (
    select(
        SubjectOffering.id,
        SubjectOffering.updated_at,
        SubjectOffering.subject_id,
        SubjectOffering.academic_year_id,
        Subject.name.label("subject"),
        ClassGroup.name.label("group_name"),
        ClassGroup.code.label("group_code"),
        ClassGroup.institution_id,
    )
    .join(Subject, Subject.id == SubjectOffering.subject_id)
    .join(ClassGroup, ClassGroup.id == SubjectOffering.class_group_id)
)


def org_out(row: Any) -> dict[str, Any]:
    return {**base(row), "name": row.name, "type": "school", "identifier": row.id}


def session_out(row: Any) -> dict[str, Any]:
    return {
        **base(row),
        "title": row.academic_year,
        "type": "schoolYear",
        "startDate": row.starts_on.isoformat(),
        "endDate": row.ends_on.isoformat(),
        "schoolYear": str(row.ends_on.year),
    }


def course_out(row: Any) -> dict[str, Any]:
    return {**base(row), "title": row.name, "courseCode": row.code, "org": ref("org", row.institution_id)}


def class_out(row: Any) -> dict[str, Any]:
    return {
        **base(row),
        "title": f"{row.subject} ({row.group_name})",
        "classCode": row.group_code,
        "classType": "scheduled",
        "course": ref("course", row.subject_id),
        "school": ref("org", row.institution_id),
        "terms": [ref("academicSession", row.academic_year_id)],
    }


def users_query(*kinds: str) -> Any:
    """People with a current role as staff or learner, once each. A person with both counts as a teacher."""
    day = day_at(RoleProfile.institution_id)
    current = select(
        RoleProfile.person_id,
        func.max(RoleProfile.kind).label("kind"),
        func.min(RoleProfile.institution_id).label("institution_id"),
    ).where(
        RoleProfile.kind.in_(("staff", "learner")),
        RoleProfile.status == "active",
        RoleProfile.effective_from <= day,
        or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= day),
    )
    people = current.group_by(RoleProfile.person_id).subquery()
    return (
        select(
            Person.id,
            Person.updated_at,
            Person.legal_name,
            Person.preferred_name,
            Person.is_minor,
            Person.email,
            people.c.kind,
            people.c.institution_id,
        )
        .join(people, people.c.person_id == Person.id)
        .where(people.c.kind.in_(kinds), Person.retention_state == "active")
    )


def user_out(row: Any) -> dict[str, Any]:
    given, _, family = row.legal_name.strip().rpartition(" ")
    org = ref("org", row.institution_id)
    role = "teacher" if row.kind == "staff" else "student"
    return {
        **base(row),
        "enabledUser": "true",
        "givenName": given or family,
        "familyName": family if given else "",
        **({"preferredFirstName": row.preferred_name} if row.preferred_name else {}),
        # The address of a minor is restricted data, and no client may hold that right.
        **({"email": row.email} if row.email and not row.is_minor else {}),
        "roles": [{"roleType": "primary", "role": role, "org": org}],
    }


def enrolments_query() -> Any:
    """A learner of a class group is a student in each of its classes; each teacher of an offering is a teacher."""
    day = day_at(ClassGroup.institution_id)
    students = (
        select(
            (SubjectOffering.id + literal(".") + Enrolment.id).label("id"),
            func.greatest(Enrolment.updated_at, SubjectOffering.updated_at).label("updated_at"),
            Learner.person_id,
            SubjectOffering.id.label("class_id"),
            ClassGroup.institution_id,
            literal("student", String()).label("role"),
            Enrolment.effective_from.label("begins"),
            Enrolment.effective_to.label("ends"),
        )
        .join(Enrolment, Enrolment.class_group_id == SubjectOffering.class_group_id)
        .join(Learner, Learner.id == Enrolment.learner_id)
        .join(ClassGroup, ClassGroup.id == SubjectOffering.class_group_id)
        .where(
            Enrolment.status == "active",
            Learner.status == "enrolled",
            Enrolment.effective_from <= day,
            or_(Enrolment.effective_to.is_(None), Enrolment.effective_to >= day),
        )
    )
    teachers = (
        select(
            (SubjectOffering.id + literal(".") + RoleProfile.id).label("id"),
            SubjectOffering.updated_at.label("updated_at"),
            RoleProfile.person_id,
            SubjectOffering.id.label("class_id"),
            ClassGroup.institution_id,
            literal("teacher", String()).label("role"),
            RoleProfile.effective_from.label("begins"),
            RoleProfile.effective_to.label("ends"),
        )
        .join(RoleProfile, RoleProfile.id == func.any(SubjectOffering.staff_profile_ids))
        .join(ClassGroup, ClassGroup.id == SubjectOffering.class_group_id)
        .where(RoleProfile.status == "active")
    )
    return union_all(students, teachers)


def enrolment_out(row: Any) -> dict[str, Any]:
    return {
        **base(row),
        "user": ref("user", row.person_id),
        "class": ref("class", row.class_id),
        "school": ref("org", row.institution_id),
        "role": row.role,
        "beginDate": row.begins.isoformat(),
        **({"endDate": row.ends.isoformat()} if row.ends else {}),
    }
