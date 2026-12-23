"""M74 background work (D264, D266, D288): sends due schedules, makes the files in the queue, deletes old files.

A file is always made with the rights its receiver has at that moment. A failure keeps only a short code: never a row,
a name or a driver message.
"""

import logging
from datetime import UTC, datetime, timedelta
from typing import cast

from sqlalchemy import or_, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.concurrency import run_in_threadpool

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.entitlements import module_enabled
from nexus.core.errors import ApiError
from nexus.core.events import emit_event
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized, load_grants
from nexus.core.request_context import RequestContext
from nexus.core.storage import ObjectStore
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import Person, RoleProfile, User
from nexus.modules.m07.models import NotificationTemplate
from nexus.modules.m48.service import object_store
from nexus.modules.m60.service import tenant_today
from nexus.modules.m74 import engine, files, service
from nexus.modules.m74.models import Report, Run, Schedule
from nexus.modules.m74.runs import FILE_DAYS
from nexus.modules.m74.write_router import due
from nexus.settings import Settings

log = logging.getLogger("nexus.m74.jobs")
Sessions = async_sessionmaker[AsyncSession]
FILES_PER_TURN = 5
LOST_AFTER = timedelta(minutes=15)
EVENT = "m74.reportFile.ready"
CHANNELS = ["push", "email"]
MESSAGES = {
    "en": ("Report ready", "A scheduled report is ready. Open NexusCampus to download it."),
    "hi": ("रिपोर्ट तैयार है", "एक निर्धारित रिपोर्ट तैयार है। डाउनलोड करने के लिए NexusCampus खोलें।"),
    "ta": ("அறிக்கை தயார்", "திட்டமிட்ட அறிக்கை ஒன்று தயாராக உள்ளது. பதிவிறக்க NexusCampus-ஐத் திறக்கவும்."),
}


async def viewer_for(session: AsyncSession, ctx: TenantContext, staff_id: str) -> service.Viewer | None:
    """The rights a member of staff has now; None when they may not hold report files at all."""
    if not await module_enabled(session, ctx.tenant_id, "M74"):
        return None
    user = await session.scalar(
        select(User)
        .join(RoleProfile, RoleProfile.person_id == User.person_id)
        .where(RoleProfile.id == staff_id, User.status == "active")
        .order_by(User.id)
        .limit(1)
    )
    if user is None:
        return None
    request = RequestContext(tenant=ctx, db=session, user_id=user.id, person_id=user.person_id, session_id="")
    auth = Authorized(request, await load_grants(session, user.id))
    viewer = await service.viewer_of(auth)
    allowed = auth.grants.has(service.READ) and auth.grants.has(service.EXPORT)
    return viewer if allowed and staff_id in viewer.staff_ids else None


async def _open_report(viewer: service.Viewer | None, report_id: str) -> Report | None:
    if viewer is None:
        return None
    try:
        return await viewer.report(report_id)
    except ApiError:
        return None


async def _record(session: AsyncSession, ctx: TenantContext, action: str, kind: str, row_id: str, *names: str) -> None:
    entry = AuditInput(action=action, actor_kind="system", target_type=kind, target_id=row_id, changes=changes(*names))
    await record_audit(session, ctx, entry)


async def queue_due(sessions: Sessions, settings: Settings, ctx: TenantContext, now: datetime) -> int:
    """One run per receiver who may open the report now; the others get nothing (D266). Missed times are not made up."""
    made = 0
    async with tenant_transaction(sessions, ctx, settings, write=True) as session:
        stmt = select(Schedule).where(Schedule.active, Schedule.next_run_at <= now)
        stmt = stmt.order_by(Schedule.next_run_at, Schedule.id).limit(50).with_for_update(skip_locked=True)
        for row in list(await session.scalars(stmt)):
            for staff_id in row.recipient_staff_profile_ids:
                if await _open_report(await viewer_for(session, ctx, staff_id), row.report_id) is None:
                    continue
                run = Run(
                    id=new_id("rrn"),
                    tenant_id=ctx.tenant_id,
                    report_id=row.report_id,
                    schedule_id=row.id,
                    requested_by_staff_profile_id=staff_id,
                    status="queued",
                    format=row.format,
                    created_at=now,
                )
                session.add(run)
                made += 1
            row.next_run_at = due(row, now)
            await _record(session, ctx, "m74.reportSchedule.sent", "reportSchedule", row.id, "nextRunAt")
    return made


async def _claim(
    sessions: Sessions, settings: Settings, ctx: TenantContext, store: ObjectStore, now: datetime
) -> str | None:
    """Takes the oldest waiting file. A run that was cut off long ago is closed, so it cannot stop the worker again."""
    async with tenant_transaction(sessions, ctx, settings, write=True) as session:
        await session.execute(
            update(Run)
            .where(Run.status == "running", Run.started_at < now - LOST_AFTER)
            .values(status="failed", error_code="interrupted", finished_at=now)
        )
        stmt = select(Run).where(Run.status == "queued").order_by(Run.created_at, Run.id).limit(1)
        row = await session.scalar(stmt.with_for_update(skip_locked=True))
        if row is None:
            return None
        row.status, row.started_at = "running", now
        row.storage_key = store.new_key(ctx.tenant_id, "m74")
        return row.id


async def _notify(session: AsyncSession, ctx: TenantContext, run: Run, now: datetime) -> None:
    for channel in CHANNELS:
        for locale, (subject, body) in MESSAGES.items():
            template = insert(NotificationTemplate).values(
                id=new_id("ntp"),
                tenant_id=ctx.tenant_id,
                event_type=EVENT,
                channel=channel,
                locale=locale,
                subject=subject if channel == "email" else None,
                body=body,
                version=1,
                enabled=True,
                updated_at=now,
            )
            await session.execute(template.on_conflict_do_nothing(constraint="one_per_event_channel_locale"))
    person = await session.scalar(
        select(RoleProfile.person_id).where(RoleProfile.id == run.requested_by_staff_profile_id)
    )
    payload = {"recipientPersonIds": [person], "values": {}, "channels": CHANNELS}
    await emit_event(session, ctx, event_type=EVENT, actor_id=None, correlation_id=f"m74-{run.id}", payload=payload)


async def _make(session: AsyncSession, ctx: TenantContext, store: ObjectStore, run: Run) -> str | None:
    """Makes and stores the file; returns why not, if it could not."""
    viewer = await viewer_for(session, ctx, run.requested_by_staff_profile_id)
    report = await _open_report(viewer, run.report_id)
    if viewer is None or report is None:
        return "not_open"
    kind = cast(files.FileFormat, run.format)
    try:
        result = await engine.run(
            viewer.auth, report, viewer.datasets[report.dataset_code], files.MAX_ROWS[kind], for_file=True
        )
    except engine.TooSlow:
        return "too_slow"
    if result.row_count > files.MAX_ROWS[kind]:
        return "too_many_rows"
    wanted = await session.scalar(select(Person.preferred_locale).where(Person.id == viewer.auth.ctx.person_id))
    usual = await session.scalar(
        select(Institution.default_locale)
        .join(RoleProfile, RoleProfile.institution_id == Institution.id)
        .where(RoleProfile.id == run.requested_by_staff_profile_id)
    )
    data = await run_in_threadpool(
        files.write,
        kind,
        result,
        title=report.name,
        language=files.language_of(wanted, usual),
        day=await tenant_today(viewer.auth),
    )
    if run.storage_key is None:
        raise ValueError("a claimed run has a place for its file")
    await run_in_threadpool(store.put, ctx.tenant_id, run.storage_key, data, files.CONTENT_TYPES[kind])
    run.file_id, run.row_count = new_id("fil"), result.row_count
    return None


async def make_file(
    sessions: Sessions, settings: Settings, ctx: TenantContext, store: ObjectStore, run_id: str
) -> None:
    error: str | None = "internal"
    try:
        async with tenant_transaction(sessions, ctx, settings, write=True) as session:
            run = await session.get_one(Run, run_id)
            with session.no_autoflush:
                error = await _make(session, ctx, store, run)
                now = datetime.now(UTC)
                run.status = "failed" if error else "succeeded"
                run.error_code, run.finished_at = error, now
            await session.flush()
            names = ("status", "errorCode") if error else ("status", "rowCount")
            await _record(session, ctx, "m74.reportFile.made", "reportRun", run.id, *names)
            if error is None and run.schedule_id is not None:
                await _notify(session, ctx, run, now)
    except Exception as exc:  # the row is closed below; the driver's message can hold values
        log.warning("report file failed: %s", type(exc).__name__)
        async with tenant_transaction(sessions, ctx, settings, write=True) as session:
            await session.execute(
                update(Run)
                .where(Run.id == run_id, Run.status == "running")
                .values(status="failed", error_code="internal", finished_at=datetime.now(UTC))
            )


async def delete_old(
    sessions: Sessions, settings: Settings, ctx: TenantContext, store: ObjectStore, now: datetime
) -> int:
    async with tenant_transaction(sessions, ctx, settings, write=True) as session:
        stmt = select(Run).where(
            Run.storage_key.is_not(None), or_(Run.status == "failed", Run.finished_at < now - FILE_DAYS)
        )
        rows = list(await session.scalars(stmt.limit(200).with_for_update(skip_locked=True)))
        for row in rows:
            if row.storage_key is not None:
                await run_in_threadpool(store.delete, ctx.tenant_id, row.storage_key)
            row.storage_key = None
    return len(rows)


async def work_all(sessions: Sessions, settings: Settings, now: datetime) -> int:
    async with sessions() as session:
        tenants = list((await session.execute(text("SELECT * FROM nexus_report_tenants()"))).scalars())
    total = 0
    for tenant_id in tenants:
        ctx = TenantContext(tenant_id)
        try:
            total += await queue_due(sessions, settings, ctx, now)
            store = await run_in_threadpool(object_store, settings)
            for _ in range(FILES_PER_TURN):
                run_id = await _claim(sessions, settings, ctx, store, now)
                if run_id is None:
                    break
                await make_file(sessions, settings, ctx, store, run_id)
                total += 1
            total += await delete_old(sessions, settings, ctx, store, now)
        except ApiError:
            log.info("report files skipped tenant")
        except Exception as exc:
            log.warning("report files failed for tenant: %s", type(exc).__name__)
    return total
