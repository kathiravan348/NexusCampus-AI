"""Jobs that run by the clock inside the outbox worker. Each takes the session factory, the settings and the time and
returns how many rows it wrote. One failing job is logged and never stops the others; it runs again at its next turn.
"""

import logging
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from time import monotonic

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from nexus.modules.m28.weekly import summarise_all
from nexus.modules.m53.overdue import sweep_all
from nexus.modules.m60 import retention as visitors
from nexus.modules.m73.figures import compute_all
from nexus.modules.m74.jobs import work_all
from nexus.modules.m75.connectors import sync_all
from nexus.modules.m75.deliveries import deliver_all
from nexus.modules.m79.jobs import watch_all
from nexus.modules.m81.jobs import take_all
from nexus.modules.m82.refresh import refresh
from nexus.modules.m92.health import check_all
from nexus.modules.m92.watching import sweep_all as end_views
from nexus.settings import Settings

log = logging.getLogger("nexus.worker")
Job = Callable[[async_sessionmaker[AsyncSession], Settings, datetime], Awaitable[int]]
JOBS: tuple[tuple[str, float, Job], ...] = (
    ("overdue out-passes", 60, sweep_all),
    ("group figures", 3600, compute_all),
    ("report files", 5, work_all),
    ("trust centre", 60, refresh),
    ("webhooks", 5, deliver_all),
    ("service syncs", 30, sync_all),
    ("campus servers", 60, watch_all),
    ("meter usage", 3600, take_all),
    ("weekly summaries", 1800, summarise_all),
    ("recorder checks", 30, check_all),
    ("camera views", 5, end_views),
    ("old visitor passes", 3600, visitors.sweep_all),
)


class Periodic:
    def __init__(self, jobs: tuple[tuple[str, float, Job], ...] = JOBS) -> None:
        self.jobs = jobs
        self.last: dict[str, float] = {}

    async def run_due(self, sessions: async_sessionmaker[AsyncSession], settings: Settings) -> None:
        for name, seconds, job in self.jobs:
            started = monotonic()
            if started - self.last.get(name, float("-inf")) < seconds:
                continue
            self.last[name] = started
            try:
                count = await job(sessions, settings, datetime.now(UTC))
            except Exception:
                log.exception("%s failed", name)
                continue
            if count:
                log.info("%s: %d", name, count)
