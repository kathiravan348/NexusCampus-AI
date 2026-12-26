"""The home of people who manage fees (NEX-855)."""

from datetime import timedelta

from sqlalchemy import func, select

from nexus.modules.m15.places import learners_at
from nexus.modules.m18.models import FeeInvoice
from nexus.modules.m28.home_leader import FEES_MONTH, FEES_MONTHS, FEES_OVERDUE, FEES_READ, received
from nexus.modules.m28.home_parts import Figure, Found, Home
from nexus.modules.m28.viewer import Viewer

#: Fees due from today to this many days ahead.
AHEAD_DAYS = 7


async def _fits(v: Viewer) -> bool:
    return not v.leader and v.auth.grants.has("m18.fees.manage")


async def _fees_today(v: Viewer, right: str) -> Found:
    return Found(await received(v, right, v.today, v.today))


async def _fees_week(v: Viewer, right: str) -> Found:
    invoice = FeeInvoice
    due = select(func.coalesce(func.sum(invoice.total - invoice.paid), 0)).where(
        invoice.status.in_(("issued", "part_paid")),
        invoice.currency == v.currency,
        invoice.due_on >= v.today,
        invoice.due_on <= v.today + timedelta(days=AHEAD_DAYS),
        invoice.learner_id.in_(learners_at(v.auth, right)),
    )
    return Found(int(await v.auth.ctx.db.scalar(due) or 0))


FEES_TODAY = Figure("feesToday", "M18", FEES_READ, "minor_units", "/fees", _fees_today)
FEES_WEEK = Figure("feesWeek", "M18", FEES_READ, "minor_units", "/fees", _fees_week)
ACCOUNTS = Home(
    "accounts",
    _fits,
    (
        FEES_TODAY,
        FEES_MONTH,
        FEES_OVERDUE,
        FEES_WEEK,
    ),
    (FEES_MONTHS,),
)
