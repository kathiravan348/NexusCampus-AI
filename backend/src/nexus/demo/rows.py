"""The community of an institution as table rows (NEX-888). Every row names only ids that another row holds."""

import random
from datetime import date
from typing import Any

from nexus.demo import structure
from nexus.demo.calendar import AcademicYear, add_months, add_years
from nexus.demo.institutions import Institution
from nexus.demo.names import MEN, WOMEN, with_initial
from nexus.demo.people import Adult, Community, Learner, Staff, phone
from nexus.demo.structure import Row, Tables, group_id, program_id, year_id

HEALTH = (
    ("allergy", "Peanut allergy", "Keep away from peanuts; tell the class teacher."),
    ("condition", "Asthma", "Carries an inhaler; no running in dusty weather."),
    ("condition", "Wears glasses", "Seat in the first two rows."),
    ("allergy", "Dust allergy", "Not on cleaning duty."),
    ("medication", "Epilepsy medicine", "The office has the doctor's instructions."),
)
PICKUP_UNTIL_AGE = 10  # Class 5
PICKUPS = (("Grandfather", MEN), ("Grandmother", WOMEN), ("Uncle", MEN), ("Aunt", WOMEN), ("Van driver", MEN))


def _person(school: Institution, id_: str, shown: str, born: date | None, minor: bool, **contact: Any) -> Row:
    return {
        "id": id_,
        "tenant_id": school.tenant_id,
        "legal_name": shown,
        "preferred_name": contact.get("preferred"),
        "date_of_birth": born,
        "is_minor": minor,
        "email": contact.get("email"),
        "phone": contact.get("phone"),
        "preferred_locale": contact.get("locale"),
        "retention_state": "active",
    }


def _profile(school: Institution, id_: str, person_id: str, kind: str, from_: date, to: date | None = None) -> Row:
    return {
        "id": id_,
        "tenant_id": school.tenant_id,
        "person_id": person_id,
        "institution_id": school.institution_id,
        "campus_id": school.campus_id,
        "kind": kind,
        "effective_from": from_,
        "effective_to": to,
        "status": "inactive" if to else "active",
    }


def learner_person(learner: Learner) -> str:
    return learner.id.replace("lrn-", "per-")


def learner_profile(learner: Learner) -> str:
    return learner.id.replace("lrn-", "rp-")


def _is_tamil(shown: str) -> bool:
    return not shown.isascii()


def on_notice(school: Institution, community: Community) -> list[Staff]:
    """Who has handed in their notice and leaves at the end of the year."""
    return [
        [s for s in community.staff if s.job.code == one.job and s.expert == one.expert][one.nth]
        for one in school.staff_plan.vacancies
        if one.nth is not None
    ]


def _staff_rows(
    school: Institution, years: tuple[AcademicYear, ...], community: Community
) -> tuple[list[Row], list[Row], list[Row], list[Row]]:
    staff, notice = community.everyone, on_notice(school, community)
    last4 = random.Random(f"{school.key}:bank")  # noqa: S311
    people, profiles, positions, jobs = [], [], [], []
    for job in school.jobs:
        parts = job.experts.items() if job.count > structure.MOST_ON_A_POST else [("", job.count)]
        for nth, (expert, count) in enumerate(parts):
            # A post of somebody on notice is still filled; a free one without a department belongs to the first.
            free = sum(one.job == job.code and one.nth is None and (one.expert == expert or not expert
                       or (not one.expert and nth == 0)) for one in school.staff_plan.vacancies)  # fmt: skip
            positions.append(
                {
                    "id": structure.position_id(school, job, expert),
                    "tenant_id": school.tenant_id,
                    "institution_id": school.institution_id,
                    "campus_id": school.campus_id,
                    "code": f"{job.code}-{expert}" if expert else job.code,
                    "title": job.title,
                    "department": f"Department {expert}" if expert else job.department,
                    "employment_type": "permanent",
                    "headcount": count + free,
                    "filled_count": count,
                    "status": "open" if free else "closed",
                }
            )
    head = next(s for s in staff if s.job.department == "Leadership")
    for number, member in enumerate(staff, 1):
        adult = member.adult
        people.append(_person(school, adult.id, adult.shown, adult.born, False, email=adult.email, phone=adult.phone))
        profiles.append(_profile(school, member.id, adult.id, "staff", member.started_on, member.left_on))
        jobs.append(
            {
                "id": member.id.replace("rp-", "emp-"),
                "tenant_id": school.tenant_id,
                "staff_profile_id": member.id,
                "position_id": structure.position_id(school, member.job, member.expert),
                "employee_number": f"{school.short.upper()}-{number:04d}",
                "employment_type": "permanent",
                "start_date": member.started_on,
                "end_date": years[-1].ends_on if member in notice else member.left_on,
                "probation_ends_on": add_months(member.started_on, 6) if member.id in community.before else None,
                "status": "left" if member.left_on else "on_notice" if member in notice else "active",
                "left_reason": member.left_reason,
                "bank_account_last4": f"{last4.randint(0, 9999):04d}",
                "line_manager_staff_profile_id": None if member is head else head.id,
            }
        )
    return people, profiles, positions, jobs


def _guardian_rows(school: Institution, community: Community) -> dict[str, list[Row]]:
    out: dict[str, list[Row]] = {name: [] for name in ("people", "role_profiles", "households")}
    out |= {"guardian_links": [], "guardian_relationships": []}
    notes = random.Random(f"{school.key}:court").sample(community.learners, 3)  # noqa: S311
    restricted = {learner.id for learner in notes}
    for home in community.homes:
        since = min(child.joined_on for child in home.children)
        tamil = _is_tamil(home.guardians[0].shown)
        for adult in home.guardians:
            out["people"].append(_guardian(school, adult, tamil))
            out["role_profiles"].append(_profile(school, adult.id.replace("per-", "rp-"), adult.id, "guardian", since))
        out["households"].append(
            {
                "id": home.id,
                "tenant_id": school.tenant_id,
                "name": f"{home.father.latin} family",
                "address": home.address,
                "learner_person_ids": [learner_person(child) for child in home.children],
                "guardian_person_ids": [adult.id for adult in home.guardians],
                "primary_language": "ta-IN",
            }
        )
        for child in home.children:
            for priority, adult in enumerate(home.guardians, 1):
                pair = {"guardian_person_id": adult.id, "learner_person_id": learner_person(child)}
                stopped = child.id in restricted and len(home.guardians) == 2 and priority == 2
                out["guardian_links"].append({"tenant_id": school.tenant_id, **pair})
                out["guardian_relationships"].append(
                    {
                        "id": f"grl-{child.id.removeprefix('lrn-')}-{priority}",
                        "tenant_id": school.tenant_id,
                        **pair,
                        "kind": adult.kind,
                        "parental_responsibility": True,
                        "lives_with_learner": not stopped,
                        "contact_priority": priority,
                        "pickup_right": "court_restricted" if stopped else "allowed",
                        "court_order_note": "Hand the learner over only to the other guardian." if stopped else None,
                        "effective_from": child.joined_on,
                    }
                )
    return out


def _pickup_rows(school: Institution, community: Community) -> list[Row]:
    """A third of the smaller learners may also be fetched by a grandparent, an uncle or the van driver."""
    rng = random.Random(f"{school.key}:pickups")  # noqa: S311
    rows: list[Row] = []
    adults = len(community.everyone) + sum(len(home.guardians) for home in community.homes)
    for child in community.learners:
        if child.status != "enrolled" or child.places[-1].level.age > PICKUP_UNTIL_AGE or rng.random() > 1 / 3:
            continue
        label, names = rng.choice(PICKUPS)
        rows.append(
            {
                "id": f"apk-{child.id.removeprefix('lrn-')}",
                "tenant_id": school.tenant_id,
                "learner_person_id": learner_person(child),
                "name": with_initial(rng.choice(names), rng.choice(MEN)),
                "phone": phone(adults + len(rows) + 1),
                "relationship_label": label,
                "valid_from": child.joined_on,
                "valid_to": None,
                "added_by_person_id": child.home.guardians[0].id,
            }
        )
    return rows


def _guardian(school: Institution, adult: Adult, tamil: bool) -> Row:
    locale = "ta-IN" if tamil else "en-IN"
    return _person(school, adult.id, adult.shown, None, False, email=adult.email, phone=adult.phone, locale=locale)


def _learner_rows(school: Institution, community: Community, today: date) -> dict[str, list[Row]]:
    rng = random.Random(f"{school.key}:health")  # noqa: S311
    out: dict[str, list[Row]] = {name: [] for name in ("people", "role_profiles", "learners")}
    for learner in community.learners:
        person = learner_person(learner)
        minor = add_years(learner.born, 18) > today
        preferred = learner.name.tamil if _is_tamil(learner.shown) else learner.name.latin
        out["people"].append(
            _person(school, person, learner.shown, learner.born, minor, preferred=preferred, email=learner.email)
        )
        out["role_profiles"].append(
            _profile(school, learner_profile(learner), person, "learner", learner.joined_on, learner.left_on)
        )
        flag = rng.choice(HEALTH) if rng.random() < 0.05 else None
        out["learners"].append(
            {
                "id": learner.id,
                "tenant_id": school.tenant_id,
                "institution_id": school.institution_id,
                "campus_id": school.campus_id,
                "person_id": person,
                "role_profile_id": learner_profile(learner),
                "learner_number": learner.number,
                "admission_date": learner.joined_on,
                "status": learner.status,
                "left_on": learner.left_on,
                "health_flags": [dict(zip(("kind", "label", "note"), flag, strict=True))] if flag else None,
                "custom_fields": {},
                "retention_state": "active",
            }
        )
    return out


def _enrolment_rows(school: Institution, years: tuple[AcademicYear, ...], community: Community) -> list[Row]:
    classes: dict[tuple[int, str, str], list[Learner]] = {}
    for learner in community.learners:
        for place in learner.places:
            classes.setdefault((place.year, place.level.code, place.section), []).append(learner)
    rolls = {
        (key[0], learner.id): str(number)
        for key, members in classes.items()
        for number, learner in enumerate(sorted(members, key=lambda one: (one.name.latin, one.id)), 1)
    }
    rows = []
    for learner in community.learners:
        for place in learner.places:
            year = years[place.year]
            rows.append(
                {
                    "id": f"enr-{learner.id.removeprefix('lrn-')}-{year.starts_on.year}",
                    "tenant_id": school.tenant_id,
                    "learner_id": learner.id,
                    "academic_year_id": year_id(school, year),
                    "program_id": program_id(school, place.level.program),
                    "year_level_id": f"ylv-{school.short}-{place.level.code}".lower(),
                    "class_group_id": group_id(school, year, place.level.code, place.section),
                    "roll_number": rolls[place.year, learner.id],
                    "status": place.status,
                    "effective_from": year.starts_on,
                    "effective_to": year.ends_on if place.status == "completed" else None,
                }
            )
    return rows


def tables(school: Institution, years: tuple[AcademicYear, ...], community: Community, today: date) -> Tables:
    """All rows, parents first. `created_at` is left to the loader."""
    staff_people, staff_profiles, positions, jobs = _staff_rows(school, years, community)
    family = _guardian_rows(school, community)
    learners = _learner_rows(school, community, today)
    calendars = [year.row(year_id(school, year), school.tenant_id, school.institution_id) for year in years]
    return [
        ("academic_calendars", calendars),
        ("people", [*staff_people, *family["people"], *learners["people"]]),
        ("role_profiles", [*staff_profiles, *family["role_profiles"], *learners["role_profiles"]]),
        *structure.tables(school, years, community.teaching),
        ("positions", positions),
        ("staff_employments", jobs),
        ("learners", learners["learners"]),
        ("enrolments", _enrolment_rows(school, years, community)),
        ("households", family["households"]),
        ("guardian_links", family["guardian_links"]),
        ("guardian_relationships", family["guardian_relationships"]),
        ("authorised_pickups", _pickup_rows(school, community)),
    ]
