"""The calendar day at a school (NEX-885, D352). Rights, roles and class places begin and end with it, not with the UTC
day: in India a right that ended yesterday would otherwise last until 05:30."""

from datetime import UTC, date, datetime
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import Date, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from nexus.modules.m01.models import Institution


def day_at(institution_id: Any) -> Any:
    """Today at the institution of a row, for a query: `day_at(RoleProfile.institution_id)`. A row without one counts by
    the first institution."""
    place = aliased(Institution)
    return (
        select(cast(func.timezone(place.time_zone, func.now()), Date))
        .order_by((place.id == institution_id).desc().nulls_last(), place.id)
        .limit(1)
        .correlate_except(place)
        .scalar_subquery()
    )


def day_at_sql(institution_id: str) -> str:
    """The same as text. `institution_id` is a fixed column of the calling query, never input."""
    return (
        "(SELECT (now() AT TIME ZONE z.time_zone)::date FROM institutions z "  # noqa: S608
        f"ORDER BY (z.id = {institution_id}) DESC NULLS LAST, z.id LIMIT 1)"
    )


async def school_day(db: AsyncSession, institution_id: str) -> date:
    """Today at one institution."""
    zone = await db.scalar(select(Institution.time_zone).where(Institution.id == institution_id))
    return datetime.now(ZoneInfo(zone) if zone else UTC).date()


def assignment_day(ra: str, at: str = "now()") -> str:
    """SQL: the day at the place a role assignment (table or alias `ra`) was given for. A group, an own or an unknown
    place counts by the first institution. `ra` and `at` are fixed names of the calling query, never input."""
    return (
        f"({at} AT TIME ZONE COALESCE("  # noqa: S608
        f"(SELECT z.time_zone FROM institutions z WHERE z.id = CASE {ra}.scope_kind "
        f"WHEN 'institution' THEN {ra}.scope_target_id "
        f"WHEN 'campus' THEN (SELECT zc.institution_id FROM campuses zc WHERE zc.id = {ra}.scope_target_id) "
        f"WHEN 'class' THEN (SELECT zg.institution_id FROM class_groups zg WHERE zg.id = {ra}.scope_target_id) END), "
        f"(SELECT z.time_zone FROM institutions z WHERE {ra}.scope_kind = 'group' "
        f"AND z.group_id = {ra}.scope_target_id ORDER BY z.id LIMIT 1), "
        "(SELECT z.time_zone FROM institutions z ORDER BY z.id LIMIT 1), 'UTC'))::date"
    )
