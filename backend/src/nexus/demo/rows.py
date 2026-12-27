"""The community of an institution as table rows (NEX-888). Every row names only ids that another row holds."""

import random
from datetime import date
from typing import Any

from nexus.demo.calendar import AcademicYear, add_years
from nexus.demo.institutions import Institution
from nexus.demo.people import Adult, Community, Learner, Staff

Row = dict[str, Any]
Tables = list[tuple[str, list[Row]]]

HEALTH = (
    ("allergy", "Peanut allergy", "Keep away from peanuts; tell the class teacher."),
    ("condition", "Asthma", "Carries an inhaler; no running in dusty weather."),
    ("condition", "Wears glasses", "Seat in the first two rows."),
    ("allergy", "Dust allergy", "Not on cleaning duty."),
    ("medication", "Epilepsy medicine", "The office has the doctor's instructions."),
)


def year_id(school: Institution, year: AcademicYear) -> str:
    return f"cal-{school.short}-{year.starts_on.year}"


def group_id(school: Institution, year: AcademicYear, level: str, section: str) -> str:
    return f"clg-{school.short}-{year.starts_on.year}-{level}{section}".lower()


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


def _staff_rows(school: Institution, staff: list[Staff]) -> tuple[list[Row], list[Row], list[Row], list[Row]]:
    people, profiles, positions, jobs = [], [], [], []
    for job in school.jobs:
        positions.append(
            {
                "id": f"pos-{school.short}-{job.code}".lower(),
                "tenant_id": school.tenant_id,
                "institution_id": school.institution_id,
                "campus_id": school.campus_id,
                "code": job.code,
                "title": job.title,
                "department": job.department,
                "employment_type": "permanent",
                "headcount": job.count,
                "filled_count": job.count,
                "status": "closed",
            }
        )
    head = next(s for s in staff if s.job.department == "Leadership")
    for number, member in enumerate(staff, 1):
        adult = member.adult
        people.append(_person(school, adult.id, adult.shown, adult.born, False, email=adult.email, phone=adult.phone))
        profiles.append(_profile(school, member.id, adult.id, "staff", member.started_on))
        jobs.append(
            {
                "id": member.id.replace("rp-", "emp-"),
                "tenant_id": school.tenant_id,
                "staff_profile_id": member.id,
                "position_id": f"pos-{school.short}-{member.job.code}".lower(),
                "employee_number": f"{school.short.upper()}-{number:04d}",
                "employment_type": "permanent",
                "start_date": member.started_on,
                "status": "active",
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


def _structure_rows(school: Institution, years: tuple[AcademicYear, ...], staff: list[Staff]) -> Tables:
    tenant, institution = school.tenant_id, school.institution_id
    base = {"tenant_id": tenant, "institution_id": institution}
    span = {code: sum(1 for level in school.levels if level.program == code) for code in school.programs}
    programs = [
        {
            "id": f"prg-{school.short}-{code}".lower(),
            **base,
            "code": code,
            "name": name,
            "kind": kind,
            "duration_years": span[code],
            "active": True,
        }
        for code, (name, kind) in school.programs.items()
    ]
    levels = [
        {
            "id": f"ylv-{school.short}-{level.code}".lower(),
            "tenant_id": tenant,
            "program_id": f"prg-{school.short}-{level.program}".lower(),
            "code": level.code,
            "name": level.name,
            "order": level.order,
        }
        for level in school.levels
    ]
    groups: list[Row] = []
    for year in years:
        for level in school.levels:
            for section in level.sections:
                groups.append(
                    {
                        "id": group_id(school, year, level.code, section),
                        **base,
                        "campus_id": school.campus_id,
                        "academic_year_id": year_id(school, year),
                        "program_id": f"prg-{school.short}-{level.program}".lower(),
                        "year_level_id": f"ylv-{school.short}-{level.code}".lower(),
                        "kind": "section",
                        "code": f"{level.code}-{section}",
                        "name": f"{level.name} {section}",
                        "capacity": level.size + 4,
                        "homeroom_staff_profile_id": class_teacher(school, year, staff, level.code, section),
                    }
                )
    return [("programs", programs), ("year_levels", levels), ("class_groups", groups)]


def class_teacher(school: Institution, year: AcademicYear, staff: list[Staff], level: str, section: str) -> str:
    """Another teacher leads the class each year."""
    teachers = [member.id for member in staff if member.job.teaching and member.job.department != "Leadership"]
    classes = [(one.code, letter) for one in school.levels for letter in one.sections]
    return teachers[(classes.index((level, section)) + year.index) % len(teachers)]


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
                    "program_id": f"prg-{school.short}-{place.level.program}".lower(),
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
    staff_people, staff_profiles, positions, jobs = _staff_rows(school, community.staff)
    family = _guardian_rows(school, community)
    learners = _learner_rows(school, community, today)
    calendars = [year.row(year_id(school, year), school.tenant_id, school.institution_id) for year in years]
    return [
        ("academic_calendars", calendars),
        ("people", [*staff_people, *family["people"], *learners["people"]]),
        ("role_profiles", [*staff_profiles, *family["role_profiles"], *learners["role_profiles"]]),
        *_structure_rows(school, years, community.staff),
        ("positions", positions),
        ("staff_employments", jobs),
        ("learners", learners["learners"]),
        ("enrolments", _enrolment_rows(school, years, community)),
        ("households", family["households"]),
        ("guardian_links", family["guardian_links"]),
        ("guardian_relationships", family["guardian_relationships"]),
    ]
