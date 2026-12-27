"""Who can use the demo (NEX-889): six people who sign in, and user records for staff, guardians and older learners.

Only the six get a password in Keycloak (`sign_in.py`). The other records make the lists of accounts as long as in a
real school; nobody can sign in with them.
"""

import random
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from nexus.demo import roles
from nexus.demo.calendar import INDIA, AcademicYear
from nexus.demo.college_life import lives_in
from nexus.demo.institutions import Institution
from nexus.demo.people import Adult, Community, Learner
from nexus.demo.rows import learner_person
from nexus.demo.structure import Row, Tables, group_id, year_id

LEARNERS_WITH_CLASSES_FROM = 6
LEARNERS_WITH_ACCOUNT_FROM = 14  # the age reached in Class 9


@dataclass(frozen=True)
class Account:
    """One of the six; `email` is also the name to sign in with."""

    label: str
    person_id: str
    name: str
    email: str


def parent_of_two(community: Community) -> tuple[Adult, Learner]:
    """A guardian of exactly two learners who are here, both past kindergarten, and the elder of the two."""
    for past_kindergarten in (True, False):
        for home in community.homes:
            here = [child for child in home.children if child.status == "enrolled"]
            small = any(child.places[-1].level.age < LEARNERS_WITH_CLASSES_FROM for child in here)
            if len(here) == len(home.children) == 2 and not (small and past_kindergarten):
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

    of_staff(community.staff[0].job.title, "HEAD", "principal")
    of_staff("Office", "OFFICE", "office")
    of_staff("Accountant", "ACCT", "accounts")
    parent, elder = parent_of_two(community)
    place = elder.places[-1]
    teacher_id = community.teaching.leaders[years[-1].index, place.level.code, place.section]
    teacher = next(s for s in community.staff if s.id == teacher_id)
    label = f"Class teacher of {place.level.name} {place.section}"
    add(label, teacher.adult.id, teacher.adult, f"teacher@{school.domain}")
    add("Parent of two learners", parent.id, parent, f"parent.{school.key}@family.test")
    special = school.college or school.prep
    shown = special.shown if special else ""
    last = next((one for one in school.levels if one.code == shown), school.levels[-1])
    if last.age >= LEARNERS_WITH_ACCOUNT_FROM:
        here = [x for x in community.learners if x.status == "enrolled" and x.places[-1].level is last]
        hostel = school.college.hostel if school.college else None
        # In a college somebody who lives there, so that the pages of the hostel show something.
        learner = next((x for x in here if hostel and lives_in(hostel, x)), here[0])
        add(f"Learner in {last.name}", learner_person(learner), learner, f"learner@student.{school.domain}")
    return accounts


def _seen(rng: random.Random, today: date) -> datetime:
    day = today - timedelta(rng.randint(0, 20))
    return datetime.combine(day, time(rng.randint(6, 9), rng.randint(0, 59)), INDIA)


def tables(
    school: Institution, years: tuple[AcademicYear, ...], community: Community, accounts: list[Account], today: date
) -> Tables:
    """Users and what each may do."""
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

    for member in community.staff:
        user_id = user(member.adult.id, str(member.adult.email))
        if member.job.role:
            grant(user_id, f"{system}{member.job.role}", "institution", school.institution_id)
        # A teacher sees the classes they teach this year, and no others.
        taught = {(one.level.code, one.section): None for one in community.teaching.of(this_year.index, member.id)}
        for level, section in taught:
            grant(user_id, f"{system}teacher", "class", group_id(school, this_year, level, section), for_year=True)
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
    return [*roles.tables(school), ("users", users), ("role_assignments", grants)]
