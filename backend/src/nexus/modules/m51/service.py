"""Tenant-scoped M51 lookups and weekly cover totals (D179)."""

import re
from datetime import date

from sqlalchemy import Date, DateTime, Integer, Time, cast, column, extract, func, select, true
from sqlalchemy.dialects.postgresql import JSONB

from nexus.core.errors import ApiError
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.modules.m47.service import not_found
from nexus.modules.m51.models import COUNTED_STATUSES, CoverAssignment, CoverRequest
from nexus.modules.m51.schemas import CoverLoadOut

READ = "m51.cover.read"
MANAGE = "m51.cover.manage"


async def request_row(auth: Authorized, request_id: str) -> CoverRequest:
    row = await auth.ctx.db.scalar(select(CoverRequest).where(CoverRequest.id == request_id))
    if row is None:
        raise not_found()
    return row


def date_filter(value: str | None) -> date | None:
    value = (value or "").strip()
    if not value:
        return None
    if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        try:
            return date.fromisoformat(value)
        except ValueError:
            pass
    raise ApiError(400, "invalid_request", "Enter a valid calendar date in YYYY-MM-DD format.")


async def loads(auth: Authorized, page: PageQuery, requested_week: date | None) -> Page[CoverLoadOut]:
    week = cast(func.date_trunc("week", cast(CoverRequest.date, DateTime)), Date)
    period = func.jsonb_array_elements(CoverRequest.periods).table_valued(column("value", JSONB())).lateral()
    duration = cast(period.c.value["endsAt"].astext, Time) - cast(period.c.value["startsAt"].astext, Time)
    statement = (
        select(
            CoverAssignment.tenant_id,
            CoverAssignment.cover_staff_profile_id.label("staff_profile_id"),
            week.label("week_start"),
            func.count().label("covers"),
            cast(func.sum(extract("epoch", duration) / 60), Integer).label("minutes"),
        )
        .join(
            CoverRequest,
            (CoverRequest.id == CoverAssignment.cover_request_id)
            & (CoverRequest.tenant_id == CoverAssignment.tenant_id),
        )
        .join(period, period.c.value["timetableSlotId"].astext == CoverAssignment.timetable_slot_id)
        .where(CoverAssignment.status.in_(COUNTED_STATUSES))
        .group_by(CoverAssignment.tenant_id, CoverAssignment.cover_staff_profile_id, week)
    )
    if requested_week is not None:
        statement = statement.where(week == requested_week)

    # Reuse the grouped rows for the total, including pages beyond the last record.
    grouped = statement.cte("cover_loads")
    total = select(func.count().label("total")).select_from(grouped).subquery()
    paged = (
        select(grouped)
        .order_by(grouped.c.week_start, grouped.c.staff_profile_id)
        .limit(page.page_size)
        .offset(page.offset)
        .subquery()
    )
    result = await auth.ctx.db.execute(
        select(total.c.total, paged)
        .select_from(total.outerjoin(paged, true()))
        .order_by(paged.c.week_start, paged.c.staff_profile_id)
    )
    rows = result.all()
    items = [CoverLoadOut.model_validate(row, from_attributes=True) for row in rows if row.tenant_id is not None]
    return Page.of(items, rows[0].total, page)
