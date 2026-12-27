"""Programs, classes, subjects and who teaches them as table rows (M15, NEX-888 and NEX-894)."""

from typing import Any

from nexus.demo.calendar import AcademicYear
from nexus.demo.institutions import Institution, Job
from nexus.demo.teaching import Taught, Teaching

Row = dict[str, Any]
Tables = list[tuple[str, list[Row]]]


def year_id(school: Institution, year: AcademicYear) -> str:
    return f"cal-{school.short}-{year.starts_on.year}"


def group_id(school: Institution, year: AcademicYear, level: str, section: str) -> str:
    return f"clg-{school.short}-{year.starts_on.year}-{level}{section}".lower()


def program_id(school: Institution, code: str) -> str:
    """Numbered, because lists of programs come in the order of their ids: kindergarten first."""
    return f"prg-{school.short}-{list(school.programs).index(code) + 1}-{code}".lower()


def subject_id(school: Institution, code: str) -> str:
    return f"sub-{school.short}-{code}".lower()


#: The product takes at most 500 people on one post.
MOST_ON_A_POST = 499


def position_id(school: Institution, job: Job, expert: str = "") -> str:
    """The post of somebody. A job with very many people has one for each department."""
    many = f"-{expert or next(iter(job.experts))}" if job.count > MOST_ON_A_POST else ""
    return f"pos-{school.short}-{job.code}{many}".lower()


def offering_id(school: Institution, year: AcademicYear, one: Taught) -> str:
    return f"off{group_id(school, year, one.level.code, one.section).removeprefix('clg')}-{one.lesson.subject}".lower()


def tables(school: Institution, years: tuple[AcademicYear, ...], teaching: Teaching) -> Tables:
    tenant, institution = school.tenant_id, school.institution_id
    base = {"tenant_id": tenant, "institution_id": institution}
    span = {code: sum(1 for level in school.levels if level.program == code) for code in school.programs}
    programs = [
        {
            "id": program_id(school, code),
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
            "program_id": program_id(school, level.program),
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
                        "program_id": program_id(school, level.program),
                        "year_level_id": f"ylv-{school.short}-{level.code}".lower(),
                        "kind": "section",
                        "code": f"{level.code}-{section}",
                        "name": level.title(section),
                        "capacity": level.size + 4,
                        "homeroom_staff_profile_id": teaching.leaders[year.index, level.code, section],
                    }
                )
    subjects = [
        {"id": subject_id(school, code), **base, "code": code, "name": one.name, "kind": one.kind, "active": True}
        for code, one in school.subjects.items()
    ]
    return [
        ("programs", programs),
        ("year_levels", levels),
        ("class_groups", groups),
        ("subjects", subjects),
        ("subject_offerings", [_offering(school, years[one.year], one) for one in teaching.lessons]),
    ]


def _offering(school: Institution, year: AcademicYear, one: Taught) -> Row:
    group = group_id(school, year, one.level.code, one.section)
    return {
        "id": offering_id(school, year, one),
        "tenant_id": school.tenant_id,
        "academic_year_id": year_id(school, year),
        "class_group_id": group,
        "subject_id": subject_id(school, one.lesson.subject),
        "staff_profile_ids": [one.teacher],
        "weekly_periods": one.lesson.periods,
    }
