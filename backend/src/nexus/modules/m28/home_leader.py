"""The home of principals and administrators (NEX-853); other homes use its attendance and fee figures too."""

from datetime import date, datetime, time, timedelta
from typing import Any

from sqlalchemy import ColumnElement, Integer, cast, func, select

from nexus.modules.m12.models import Application
from nexus.modules.m12.places import applications_at
from nexus.modules.m15.places import learners_at
from nexus.modules.m17.latest import latest_mark
from nexus.modules.m17.models import AttendanceMark, AttendanceSession
from nexus.modules.m17.places import sessions_at
from nexus.modules.m18.models import FeeInvoice, FeePayment
from nexus.modules.m18.places import payments_within
from nexus.modules.m28.home_parts import Figure, Found, Home, Series
from nexus.modules.m28.service import ATTENDED, OPEN_APPLICATIONS
from nexus.modules.m28.viewer import Viewer

SCHOOL_DAYS, LOOK_BACK_DAYS, MONTHS = 10, 60, 6
HANDED_IN = ("submitted", "locked")


async def attendance_days(v: Viewer, right: str, *only: ColumnElement[bool]) -> list[tuple[date, float]]:
    """Share of learners who attended on the last school days, from registers that were handed in."""
    session, mark = AttendanceSession, AttendanceMark
    days = (
        select(session.date, func.count(), func.count().filter(mark.status.in_(ATTENDED)))
        .join(mark, mark.session_id == session.id)
        .where(
            session.status.in_(HANDED_IN),
            session.date > v.today - timedelta(days=LOOK_BACK_DAYS),
            session.date <= v.today,
            session.id.in_(sessions_at(v.auth, right)),
            latest_mark(),
            *only,
        )
        .group_by(session.date)
        .order_by(session.date.desc())
        .limit(SCHOOL_DAYS)
    )
    rows = (await v.auth.ctx.db.execute(days)).all()
    return [(day, attended / marks * 100) for day, marks, attended in reversed(rows)]


async def attendance(v: Viewer, right: str, *only: ColumnElement[bool]) -> Found | None:
    days = await attendance_days(v, right, *only)
    if not days:
        return None
    day, share = days[-1]
    session = AttendanceSession
    open_ = select(func.count()).where(
        session.date == day, session.status == "open", session.id.in_(sessions_at(v.auth, right)), *only
    )
    missing = int(await v.auth.ctx.db.scalar(open_) or 0)
    return Found(share, days[-2][1] if len(days) > 1 else None, day, missing)


def months_back(day: date, months: int) -> date:
    """The first day of the month that lies `months` before the month of `day`."""
    index = day.year * 12 + day.month - 1 - months
    return date(index // 12, index % 12 + 1, 1)


def _received(v: Viewer, right: str, start: date, end: date) -> list[ColumnElement[bool]]:
    """Payments received from `start` to `end`, for invoices in reach only and in the institution's currency."""
    invoices = select(FeeInvoice.id).where(FeeInvoice.learner_id.in_(learners_at(v.auth, right)))
    return [
        FeePayment.status == "succeeded",
        FeePayment.currency == v.currency,
        FeePayment.received_at >= datetime.combine(start, time.min, v.zone),
        FeePayment.received_at < datetime.combine(end + timedelta(days=1), time.min, v.zone),
        FeePayment.id.in_(payments_within(invoices)),
    ]


async def received(v: Viewer, right: str, start: date, end: date) -> int:
    total = select(func.coalesce(func.sum(FeePayment.amount), 0)).where(*_received(v, right, start, end))
    return int(await v.auth.ctx.db.scalar(total) or 0)


async def _fees_month(v: Viewer, right: str) -> Found:
    """Received this month, against the same days of last month."""
    first, before = months_back(v.today, 0), months_back(v.today, 1)
    same_day = min(before + timedelta(days=v.today.day - 1), first - timedelta(days=1))
    last_month = await received(v, right, before, same_day)
    return Found(await received(v, right, first, v.today), last_month or None)


async def _fees_months(v: Viewer, right: str) -> list[tuple[date, float]]:
    first = months_back(v.today, MONTHS - 1)
    local = func.timezone(v.zone.key, FeePayment.received_at)
    year, month = (cast(func.extract(part, local), Integer) for part in ("year", "month"))
    query = select(year, month, func.sum(FeePayment.amount)).where(*_received(v, right, first, v.today))
    rows: Any = (await v.auth.ctx.db.execute(query.group_by(year, month))).all()
    sums = {date(y, m, 1): int(total) for y, m, total in rows}
    if not sums:
        return []
    return [(day, sums.get(day, 0)) for day in (months_back(v.today, back) for back in reversed(range(MONTHS)))]


async def _fees_overdue(v: Viewer, right: str) -> Found:
    invoice = FeeInvoice
    owed = select(func.coalesce(func.sum(invoice.total - invoice.paid), 0)).where(
        invoice.status.in_(("issued", "part_paid")),
        invoice.currency == v.currency,
        invoice.due_on < v.today,
        invoice.learner_id.in_(learners_at(v.auth, right)),
    )
    return Found(int(await v.auth.ctx.db.scalar(owed) or 0))


async def _applications(v: Viewer, right: str) -> Found:
    waiting = select(func.count()).where(
        Application.status.in_(OPEN_APPLICATIONS), Application.id.in_(applications_at(v.auth, right))
    )
    return Found(int(await v.auth.ctx.db.scalar(waiting) or 0))


ATTENDANCE_READ, FEES_READ = "m17.attendance.read", "m18.fees.read"
ATTENDANCE = Figure("attendance", "M17", ATTENDANCE_READ, "percent", "/attendance", attendance)
ATTENDANCE_DAYS = Series("attendanceDays", "M17", ATTENDANCE_READ, "percent", attendance_days)
APPLICATIONS = Figure("applications", "M12", "m12.admissions.read", "count", "/admissions", _applications)
FEES_MONTH = Figure("feesMonth", "M18", FEES_READ, "minor_units", "/fees", _fees_month)
FEES_OVERDUE = Figure("feesOverdue", "M18", FEES_READ, "minor_units", "/fees", _fees_overdue)
FEES_MONTHS = Series("feesMonths", "M18", FEES_READ, "minor_units", _fees_months)


async def _fits(v: Viewer) -> bool:
    return v.leader


LEADER = Home(
    "leader",
    _fits,
    (
        ATTENDANCE,
        FEES_MONTH,
        FEES_OVERDUE,
        APPLICATIONS,
    ),
    (ATTENDANCE_DAYS, FEES_MONTHS),
)
