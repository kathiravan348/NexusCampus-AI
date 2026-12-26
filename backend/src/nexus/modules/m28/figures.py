"""The first figures of each role (NEX-853, D342): sums and shares only, at the places of the module's read right.

A home is one block of figures. A leader gets the leader home; other staff get every home that fits their rights.
"""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Any

from sqlalchemy import ColumnElement, Integer, cast, func, select

from nexus.core.entitlements import enabled_modules
from nexus.core.permissions import Authorized
from nexus.modules.m12.models import Application
from nexus.modules.m12.places import applications_at
from nexus.modules.m15.places import learners_at
from nexus.modules.m17.models import AttendanceMark, AttendanceSession
from nexus.modules.m17.places import sessions_at
from nexus.modules.m18.models import FeeInvoice, FeePayment
from nexus.modules.m18.places import payments_within
from nexus.modules.m28.schemas import FigureSeriesOut, FiguresOut
from nexus.modules.m28.service import ATTENDED, OPEN_APPLICATIONS
from nexus.modules.m28.viewer import Viewer, viewer_of

SCHOOL_DAYS, LOOK_BACK_DAYS, MONTHS = 10, 60, 6
HANDED_IN = ("submitted", "locked")


@dataclass(frozen=True)
class Found:
    value: float
    #: The same figure for the period before, and the day this one is about.
    previous: float | None = None
    on: date | None = None
    #: Registers of that day that are not handed in yet.
    missing: int = 0


@dataclass(frozen=True)
class Figure:
    code: str
    module: str
    right: str
    unit: str
    href: str
    find: Callable[[Viewer, str], Awaitable[Found | None]]


@dataclass(frozen=True)
class Series:
    code: str
    module: str
    right: str
    unit: str
    find: Callable[[Viewer, str], Awaitable[list[tuple[date, float]]]]


@dataclass(frozen=True)
class Home:
    code: str
    fits: Callable[[Viewer], bool]
    figures: tuple[Figure, ...]
    series: tuple[Series, ...] = ()


async def _attendance_days(v: Viewer, right: str) -> list[tuple[date, float]]:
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
        )
        .group_by(session.date)
        .order_by(session.date.desc())
        .limit(SCHOOL_DAYS)
    )
    rows = (await v.auth.ctx.db.execute(days)).all()
    return [(day, attended / marks * 100) for day, marks, attended in reversed(rows)]


async def _attendance(v: Viewer, right: str) -> Found | None:
    days = await _attendance_days(v, right)
    if not days:
        return None
    day, share = days[-1]
    session = AttendanceSession
    open_ = select(func.count()).where(
        session.date == day, session.status == "open", session.id.in_(sessions_at(v.auth, right))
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
FEES_MONTH = Figure("feesMonth", "M18", FEES_READ, "minor_units", "/fees", _fees_month)
FEES_OVERDUE = Figure("feesOverdue", "M18", FEES_READ, "minor_units", "/fees", _fees_overdue)
FEES_MONTHS = Series("feesMonths", "M18", FEES_READ, "minor_units", _fees_months)
HOMES = (
    Home(
        "leader",
        lambda v: v.leader,
        (
            Figure("attendance", "M17", ATTENDANCE_READ, "percent", "/attendance", _attendance),
            FEES_MONTH,
            FEES_OVERDUE,
            Figure("applications", "M12", "m12.admissions.read", "count", "/admissions", _applications),
        ),
        (Series("attendanceDays", "M17", ATTENDANCE_READ, "percent", _attendance_days), FEES_MONTHS),
    ),
)


async def role_figures(auth: Authorized, now: datetime | None = None) -> FiguresOut:
    v = await viewer_of(auth, now)
    on = await enabled_modules(auth.ctx.db, auth.ctx.tenant.tenant_id)

    def open_(source: Figure | Series) -> bool:
        return source.module in on and auth.grants.has(source.right)

    def shape(source: Figure | Series) -> dict[str, Any]:
        currency = v.currency if source.unit == "minor_units" else None
        return {"code": source.code, "module_id": source.module, "unit": source.unit, "currency": currency}

    homes = []
    for home in HOMES if v.staff_ids or v.leader else ():
        if not home.fits(v):
            continue
        figures = []
        for source in filter(open_, home.figures):
            found = await source.find(v, source.right)
            if found is not None:
                figures.append(shape(source) | {"href": source.href} | vars(found))
        series = []
        for line in filter(open_, home.series):
            points = [{"on": day, "value": value} for day, value in await line.find(v, line.right)]
            if points:
                series.append(FigureSeriesOut.model_validate(shape(line) | {"points": points}))
        if figures:
            homes.append({"home": home.code, "figures": figures, "series": series})
    return FiguresOut.model_validate({"homes": homes, "generated_at": v.now})
