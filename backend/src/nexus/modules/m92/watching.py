"""M92 whether a view stands (NEX-869, D350): asked before a view, before its first picture, at every sign of life of
the page and every few seconds by the worker. What no longer stands is ended, its path on the video server removed."""

import logging
from collections.abc import Iterable, Mapping
from datetime import date, datetime, timedelta
from typing import Any, Literal
from zoneinfo import ZoneInfo

import httpx2
from sqlalchemy import ColumnElement, func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from nexus.core.entitlements import module_enabled
from nexus.core.errors import ApiError
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.modules.m01.models import Institution
from nexus.modules.m92.models import Camera, CameraRecorder, CameraViewer, CameraViewing, ClassroomRule
from nexus.modules.m92.video import VideoServer
from nexus.modules.m92.watchers import Watcher, watchers
from nexus.settings import Settings

log = logging.getLogger("nexus.m92")
Stop = Literal["access_ended", "hours_over"]
End = Literal["closed", "access_ended", "hours_over", "lost"]
#: The page gives a sign of life every 10 seconds.
SILENT = timedelta(seconds=45)
#: The clocks of the API and the worker may differ a little.
SKEW = timedelta(seconds=5)


async def in_use(db: AsyncSession, camera_ids: Iterable[str]) -> dict[str, Camera]:
    """Those of the cameras that are switched on, on a recorder that is."""
    query = (
        select(Camera)
        .join(CameraRecorder, CameraRecorder.id == Camera.recorder_id)
        .where(Camera.id.in_(set(camera_ids)), Camera.active, CameraRecorder.active)
        .order_by(Camera.name, Camera.id)
    )
    return {row.id: row for row in await db.scalars(query)}


async def stops(db: AsyncSession, choices: Iterable[CameraViewer], at: datetime) -> dict[str, Stop | None]:
    """For each choice why it does not let the person watch at this moment; `None`: it does."""
    choices = list(choices)
    schools = {row.institution_id for row in choices}
    zones: dict[str, str] = {
        row.id: row.time_zone
        for row in await db.execute(select(Institution.id, Institution.time_zone).where(Institution.id.in_(schools)))
    }
    named = {camera for row in choices for camera in row.camera_ids}
    rooms = set(await db.scalars(select(Camera.id).where(Camera.id.in_(named), Camera.place_kind == "classroom")))
    unlocked = set(await db.scalars(select(ClassroomRule.institution_id).where(ClassroomRule.ended_at.is_(None))))
    known: dict[date, dict[str, Watcher]] = {}
    result: dict[str, Stop | None] = {}
    for row in choices:
        here = at.astimezone(ZoneInfo(zones[row.institution_id]))
        today = here.date()
        if today not in known:
            known[today] = await watchers(db, today)
        who = known[today].get(row.staff_profile_id)
        kinds = {camera in rooms for camera in row.camera_ids}
        allowed = who is not None and all(who.may(row.campus_id, classroom=kind) for kind in kinds)
        if row.ended_at is not None or not allowed or (True in kinds and row.institution_id not in unlocked):
            result[row.id] = "access_ended"
        elif not (
            row.from_ <= today <= row.to
            and here.isoweekday() in row.weekdays
            and row.start_time <= here.strftime("%H:%M") < row.end_time
        ):
            result[row.id] = "hours_over"
        else:
            result[row.id] = None
    return result


async def reasons(db: AsyncSession, rows: Iterable[CameraViewing], at: datetime) -> Mapping[str, Stop | None]:
    """The same for views: the choice behind it, and the camera itself."""
    rows = list(rows)
    choices = await db.scalars(
        select(CameraViewer)
        .where(CameraViewer.id.in_({row.viewer_id for row in rows}))
        .execution_options(populate_existing=True)
    )
    by_choice = await stops(db, choices, at)
    cameras = await in_use(db, {row.camera_id for row in rows})
    return {row.id: by_choice[row.viewer_id] if row.camera_id in cameras else "access_ended" for row in rows}


async def end_views(
    db: AsyncSession, video: VideoServer, which: ColumnElement[bool], reason: End, at: datetime
) -> list[str]:
    """Logs the end first, then cuts: a view that is being connected waits for this row and then finds it ended."""
    table: Any = CameraViewing
    ended = await db.scalars(
        update(CameraViewing)
        .where(CameraViewing.ended_at.is_(None), which)
        .values(ended_at=func.greatest(at, table.started_at, table.connected_at), end_reason=reason)
        .returning(CameraViewing.id)
        .execution_options(synchronize_session=False)
    )
    ids = list(ended)
    for viewing_id in ids:
        await video.cut(viewing_id)
    return ids


async def _check(session: AsyncSession, tenant: str, paths: set[str] | None, now: datetime) -> tuple[set[str], int]:
    """The views of one tenant that go on, and how many were ended."""
    query = select(CameraViewing).where(CameraViewing.ended_at.is_(None)).with_for_update()
    rows = list(await session.scalars(query))
    if not rows:
        return set(), 0
    on = await module_enabled(session, tenant, "M92")
    why = await reasons(session, rows, now)
    keep = set()
    for row in rows:
        reason: End | None = why[row.id] if on else "access_ended"
        gone = paths is not None and row.id not in paths
        if reason is None and (
            (row.seen_at or row.started_at) < now - SILENT
            or (gone and row.connected_at is not None and row.connected_at < now - SKEW)
        ):
            reason = "lost"
        if reason is None:
            keep.add(row.id)
        else:
            # A statement, not the row: that would need the tables of other modules, which a worker may not know.
            end = update(CameraViewing).where(CameraViewing.id == row.id)
            at = max(now, row.started_at, row.connected_at or now)
            values = {"ended_at": at, "end_reason": reason}
            await session.execute(end.values(values).execution_options(synchronize_session=False))
    return keep, len(rows) - len(keep)


async def sweep_all(sessions: async_sessionmaker[AsyncSession], settings: Settings, now: datetime) -> int:
    """Ends what no longer stands. A path without an open view is removed: also when a tenant could not be checked."""
    async with httpx2.AsyncClient(trust_env=False) as http:
        video = VideoServer(settings, http)
        if not video.ready:
            return 0
        # Read before the views: a path is opened only after its view was saved.
        paths = await video.paths()
        async with sessions() as session, session.begin():
            tenants = list((await session.execute(text("SELECT * FROM nexus_audit_tenants()"))).scalars())
        keep: set[str] = set()
        total = 0
        for tenant in tenants:
            try:
                async with tenant_transaction(sessions, TenantContext(tenant), settings) as session:
                    going, ended = await _check(session, tenant, paths, now)
            except ApiError:  # served from another region
                continue
            except Exception as exc:  # one tenant must not stop the others
                log.warning("views not checked for tenant: %s", type(exc).__name__)
                continue
            keep |= going
            total += ended
        for path in sorted((paths or set()) - keep):
            await video.cut(path)
    return total
