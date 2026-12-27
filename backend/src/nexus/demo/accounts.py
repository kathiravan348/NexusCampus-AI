"""Who can use the demo (NEX-889): six people who sign in, and user records for staff, guardians and older learners.

Only the six get a password in Keycloak (`sign_in.py`). The other records make the lists of accounts as long as in a
real school; nobody can sign in with them.
"""

import random
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Any

from nexus.demo.calendar import INDIA, AcademicYear
from nexus.demo.institutions import Institution
from nexus.demo.people import Adult, Community, Learner
from nexus.demo.rows import Row, Tables, class_teacher, group_id, learner_person, year_id

#: Roles the school made itself, with their rights (codes of `docs/CONTRACTS.md`).
OWN_ROLES: dict[str, tuple[str, tuple[str, ...]]] = {
    "accounts": (
        "Accountant",
        (
            "m01.institution.read",
            "m02.user.read",
            "m07.preference.manage",
            "m13.learner.read",
            "m14.family.read",
            "m15.structure.read",
            "m18.fees.manage",
            "m18.fees.read",
            "m19.accounts.manage",
            "m19.accounts.read",
            "m24.notices.read",
            "m28.dashboards.read",
            "m49.attendance.clock",
            "m49.leave.request",
            "m58.invoice.match",
            "m58.procurement.read",
            "m74.reports.read",
            "m74.reports.run",
            "m87.aid.read",
            "m90.policy.acknowledge",
            "m90.policy.read",
        ),
    ),
    "office": (
        "Office staff",
        (
            "m01.institution.read",
            "m02.user.read",
            "m07.preference.manage",
            "m12.admissions.manage",
            "m12.admissions.read",
            "m13.learner.manage",
            "m13.learner.read",
            "m14.family.manage",
            "m14.family.read",
            "m15.structure.read",
            "m16.timetable.read",
            "m17.attendance.read",
            "m17.leave.decide",
            "m18.fees.read",
            "m23.documents.issue",
            "m23.documents.read",
            "m24.notices.publish",
            "m24.notices.read",
            "m28.dashboards.read",
            "m49.attendance.clock",
            "m49.leave.request",
            "m60.visitor.manage",
            "m60.visitor.read",
            "m63.ticket.create",
            "m63.ticket.read",
            "m90.policy.acknowledge",
            "m90.policy.read",
        ),
    ),
}
LEARNERS_WITH_ACCOUNT_FROM = 14  # the age reached in Class 9


@dataclass(frozen=True)
class Account:
    """One of the six; `email` is also the name to sign in with."""

    label: str
    person_id: str
    name: str
    email: str


def _parent(community: Community) -> tuple[Adult, Learner]:
    """A guardian of exactly two learners who are here, both past kindergarten, and the elder of the two."""
    for home in community.homes:
        here = [child for child in home.children if child.status == "enrolled"]
        if len(here) == len(home.children) == 2 and all(child.places[-1].level.program != "KG" for child in here):
            return home.guardians[0], max(here, key=lambda child: child.places[-1].level.age)
    raise LookupError("no home with two learners")


def choose(school: Institution, years: tuple[AcademicYear, ...], community: Community) -> list[Account]:
    """Picks the six and gives them their addresses; call it before the rows are made."""
    accounts: list[Account] = []

    def add(label: str, person_id: str, one: Adult | Learner, email: str) -> None:
        one.email = email
        accounts.append(Account(label, person_id, one.shown, email))

    def of_staff(label: str, job: str, email: str) -> None:
        member = next(s for s in community.staff if s.job.code == job)
        add(label, member.adult.id, member.adult, f"{email}@{school.domain}")

    of_staff("Principal", "HEAD", "principal")
    of_staff("Office", "OFFICE", "office")
    of_staff("Accountant", "ACCT", "accounts")
    parent, elder = _parent(community)
    place = elder.places[-1]
    teacher_id = class_teacher(school, years[-1], community.staff, place.level.code, place.section)
    teacher = next(s for s in community.staff if s.id == teacher_id)
    label = f"Class teacher of {place.level.name} {place.section}"
    add(label, teacher.adult.id, teacher.adult, f"teacher@{school.domain}")
    add("Parent of two learners", parent.id, parent, f"parent.{school.key}@family.test")
    last = school.levels[-1]
    learner = next(x for x in community.learners if x.status == "enrolled" and x.places[-1].level is last)
    add(f"Learner in {last.name}", learner_person(learner), learner, f"learner@student.{school.domain}")
    return accounts


def _seen(rng: random.Random, today: date) -> datetime:
    day = today - timedelta(rng.randint(0, 20))
    return datetime.combine(day, time(rng.randint(6, 9), rng.randint(0, 59)), INDIA)


def tables(
    school: Institution, years: tuple[AcademicYear, ...], community: Community, accounts: list[Account], today: date
) -> Tables:
    """Users and what each may do. Staff without a role of their own here get theirs with the timetable (NEX-894)."""
    rng = random.Random(f"{school.key}:accounts")  # noqa: S311
    tenant, this_year = school.tenant_id, years[-1]
    users: list[Row] = []
    grants: list[Row] = []
    can_sign_in = {account.person_id for account in accounts}
    system = f"rol-{tenant}-"
    principal = "usr" + community.staff[0].adult.id.removeprefix("per")

    def user(person_id: str, email: str) -> str:
        user_id = "usr" + person_id.removeprefix("per")
        invited = person_id not in can_sign_in and rng.random() < 0.08
        users.append(
            {
                "id": user_id,
                "tenant_id": tenant,
                "person_id": person_id,
                "email": email,
                "status": "invited" if invited else "active",
                "mfa_enabled": False,
                "passkey_count": 0,
                "sso_only": False,
                "last_sign_in_at": None if invited or person_id in can_sign_in else _seen(rng, today),
            }
        )
        return user_id

    def grant(user_id: str, role_id: str, kind: str, target: str | None, *, for_year: bool = False) -> None:
        grants.append(
            {
                "id": f"ra-{school.short}-{len(grants) + 1:05d}",
                "tenant_id": tenant,
                "user_id": user_id,
                "role_id": role_id,
                "scope_kind": kind,
                "scope_target_id": target,
                "academic_year_id": year_id(school, this_year) if for_year else None,
                "effective_from": this_year.starts_on,
                "granted_by": principal,
            }
        )

    classes = {
        class_teacher(school, this_year, community.staff, level.code, section): group_id(
            school, this_year, level.code, section
        )
        for level in school.levels
        for section in level.sections
    }
    by_job = {"HEAD": f"{system}owner", "VHEAD": f"{system}admin"}
    by_job |= {"ACCT": f"{system}accounts", "OFFICE": f"{system}office"}
    for member in community.staff:
        user_id = user(member.adult.id, str(member.adult.email))
        if member.job.code in by_job:
            grant(user_id, by_job[member.job.code], "institution", school.institution_id)
        elif member.id in classes:
            grant(user_id, f"{system}teacher", "class", classes[member.id], for_year=True)
    for home in community.homes:
        if any(child.status == "enrolled" for child in home.children):
            for adult in home.guardians:
                if adult.email:
                    grant(user(adult.id, adult.email), f"{system}guardian", "own", None)
    for learner in community.learners:
        if learner.status == "enrolled" and learner.places[-1].level.age >= LEARNERS_WITH_ACCOUNT_FROM:
            person = learner_person(learner)
            number = learner.id.rsplit("-", 1)[-1]
            email = learner.email or f"{learner.name.latin.lower()}.{number}@student.{school.domain}"
            grant(user(person, email), f"{system}learner", "own", None)
    return [*_own_roles(school), ("users", users), ("role_assignments", grants)]


def _own_roles(school: Institution) -> Tables:
    prefix = f"rol-{school.tenant_id}-"
    base: dict[str, Any] = {"tenant_id": school.tenant_id, "system": False, "allowed_scope_kinds": ["institution"]}
    roles = [{"id": f"{prefix}{key}", "name": name, **base} for key, (name, _) in OWN_ROLES.items()]
    rights = [
        {"role_id": f"{prefix}{key}", "permission_code": code, "tenant_id": school.tenant_id}
        for key, (_, codes) in OWN_ROLES.items()
        for code in codes
    ]
    return [("roles", roles), ("role_permissions", rights)]
