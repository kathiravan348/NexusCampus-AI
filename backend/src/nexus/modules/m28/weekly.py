"""The weekly summary (NEX-864, D344): counted on Monday with the rights each person has at that moment.

The message says only that the summary is there. The numbers stay in the person's own row and are checked against the
rights again when they are read. A week that was missed is not made up.
"""

import logging
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from nexus.core.entitlements import module_enabled
from nexus.core.errors import ApiError
from nexus.core.permissions import Authorized, load_grants
from nexus.core.request_context import RequestContext
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.modules.m02.models import User
from nexus.modules.m07.notices import tell
from nexus.modules.m28.models import HomeView
from nexus.modules.m28.numbers import choices, counted
from nexus.modules.m28.viewer import Viewer, viewer_of
from nexus.settings import Settings

log = logging.getLogger("nexus.m28.weekly")
Sessions = async_sessionmaker[AsyncSession]
EVENT = "m28.weeklySummary.ready"
FROM_HOUR = 6
MESSAGES = {
    "en": ("Your weekly summary", "Your numbers of this week are ready. Open NexusCampus to see them."),
    "hi": ("आपका साप्ताहिक सारांश", "इस सप्ताह के आपके आँकड़े तैयार हैं। देखने के लिए NexusCampus खोलें।"),
    "ta": ("உங்கள் வாராந்திரச் சுருக்கம்", "இந்த வாரத்திற்கான உங்கள் எண்கள் தயார். பார்க்க NexusCampus-ஐத் திறக்கவும்."),
}


def due_week(now: datetime) -> date | None:
    """The Monday to count for: from Monday 06:00 until the end of Tuesday, in local time."""
    day = now.date()
    if day.weekday() == 0:
        return day if now.hour >= FROM_HOUR else None
    return day - timedelta(days=1) if day.weekday() == 1 else None


async def _viewer(session: AsyncSession, ctx: TenantContext, user_id: str, now: datetime) -> Viewer | None:
    user = await session.scalar(select(User).where(User.id == user_id, User.status == "active"))
    if user is None:
        return None
    request = RequestContext(tenant=ctx, db=session, user_id=user.id, person_id=user.person_id, session_id="")
    return await viewer_of(Authorized(request, await load_grants(session, user.id)), now)


async def summarise(session: AsyncSession, ctx: TenantContext, user_id: str, now: datetime) -> bool:
    row = await session.scalar(
        select(HomeView).where(HomeView.user_id == user_id, HomeView.weekly).with_for_update(skip_locked=True)
    )
    v = None if row is None else await _viewer(session, ctx, user_id, now)
    week = None if v is None else due_week(now.astimezone(v.zone))
    if row is None or v is None or week is None or (row.week is not None and row.week >= week):
        return False
    last = row.week == week - timedelta(days=7)
    before: dict[str, Any] = {line["code"]: line["value"] for line in row.summary or []} if last else {}
    figures = await counted(v, await choices(v), row.codes)
    lines = [{"code": f["code"], "value": f["value"], "previous": before.get(f["code"])} for f in figures]
    row.week, row.summary = week, lines
    if lines:
        await tell(session, ctx, EVENT, MESSAGES, [v.auth.ctx.person_id], f"m28-{user_id}-{week}", now)
    return bool(lines)


async def summarise_all(sessions: Sessions, settings: Settings, now: datetime) -> int:
    # Monday 06:00 to Tuesday midnight somewhere on earth: nothing to look for on the other days.
    if now.weekday() not in (6, 0, 1, 2):
        return 0
    async with sessions() as session, session.begin():
        tenants = list((await session.execute(text("SELECT * FROM nexus_audit_tenants()"))).scalars())
    total = 0
    for tenant_id in tenants:
        ctx = TenantContext(tenant_id)
        try:
            async with tenant_transaction(sessions, ctx, settings) as session:
                if not await module_enabled(session, tenant_id, "M28"):
                    continue
                recent = now.date() - timedelta(days=5)
                waiting = or_(HomeView.week.is_(None), HomeView.week < recent)
                people = list(await session.scalars(select(HomeView.user_id).where(HomeView.weekly, waiting)))
        except ApiError:  # served from another region or frozen: at the next turn
            log.info("weekly summary skipped a tenant")
            continue
        for user_id in people:
            try:
                async with tenant_transaction(sessions, ctx, settings, write=True) as session:
                    total += await summarise(session, ctx, user_id, now)
            except ApiError:
                log.info("weekly summary skipped a person")
            except Exception as exc:  # one person's failure stops nobody else; the driver's message can hold values
                log.warning("weekly summary failed for a person: %s", type(exc).__name__)
    return total
