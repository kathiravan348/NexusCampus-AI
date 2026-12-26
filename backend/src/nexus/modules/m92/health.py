"""Recorder health by the clock (NEX-867, D348): asks the recorders, keeps problems with a start and an end, and tells
the people who manage cameras at that campus. No message, log or problem says how to reach a recorder."""

import asyncio
import json
import logging
from dataclasses import dataclass
from datetime import datetime, timedelta
from ipaddress import IPv4Address

import httpx2
from sqlalchemy import func, or_, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from nexus.core.entitlements import module_enabled
from nexus.core.errors import ApiError
from nexus.core.events import emit_event
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.ids import new_id
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.core.vault import HttpVault, key_name
from nexus.modules.m07.models import NotificationTemplate
from nexus.modules.m92 import probe
from nexus.modules.m92.models import FIELD, Camera, CameraProblem, CameraRecorder
from nexus.settings import Settings

log = logging.getLogger("nexus.m92")
Sessions = async_sessionmaker[AsyncSession]
EVERY = timedelta(minutes=5)
TELL_AFTER = timedelta(minutes=10)
#: Seconds from which a clock counts as wrong.
CLOCK = 60
AT_ONCE = 20
MANAGE = "m92.cameras.manage"
EVENT = "m92.camera.problem"
TEXTS = {
    "en": "A camera or recorder needs attention. Open Cameras for details.",
    "hi": "किसी कैमरे या रिकॉर्डर पर ध्यान देना ज़रूरी है। विवरण के लिए कैमरे खोलें।",
    "ta": "ஒரு கேமரா அல்லது பதிவுக் கருவியைக் கவனிக்க வேண்டும். விவரங்களுக்குக் கேமராக்களைத் திறக்கவும்.",
}
#: Everybody who may manage cameras at the campus of a recorder today, on that campus's calendar.
_MANAGERS = text(
    "SELECT DISTINCT u.person_id FROM campuses c JOIN institutions i ON i.id = c.institution_id "
    "JOIN role_assignments ra ON (ra.scope_kind, ra.scope_target_id) IN "
    "(('campus', c.id), ('institution', i.id), ('group', i.group_id)) "
    "JOIN role_permissions rp ON rp.role_id = ra.role_id AND rp.tenant_id = ra.tenant_id "
    "JOIN users u ON u.id = ra.user_id AND u.status = 'active' "
    "WHERE c.id = :campus AND rp.permission_code = :right "
    "AND ra.effective_from <= (:now AT TIME ZONE i.time_zone)::date "
    "AND (ra.effective_to IS NULL OR ra.effective_to >= (:now AT TIME ZONE i.time_zone)::date) ORDER BY 1"
)


@dataclass(frozen=True)
class Item:
    id: str
    protocol: str
    sealed: str


def allowed(address: str, settings: Settings) -> bool:
    """Checked again before every call: the networks are those of whoever runs the installation."""
    return any(IPv4Address(address) in network for network in settings.camera_networks)


async def _take(session: AsyncSession, now: datetime) -> list[Item]:
    due = or_(CameraRecorder.checked_at.is_(None), CameraRecorder.checked_at <= now - EVERY)
    rows = await session.scalars(
        select(CameraRecorder)
        .where(CameraRecorder.active, CameraRecorder.access.is_not(None), due)
        .order_by(CameraRecorder.checked_at.nulls_first(), CameraRecorder.id)
        .limit(AT_ONCE)
        .with_for_update(skip_locked=True)
    )
    items = []
    for row in rows:
        row.checked_at = now
        items.append(Item(row.id, row.protocol, row.access or ""))
    return items


async def _ask(
    http: httpx2.AsyncClient, cipher: FieldCipher, settings: Settings, tenant: str, item: Item
) -> probe.Report:
    access = probe.Access(**json.loads(await cipher.decrypt(key_name(tenant, "tenant_data"), FIELD, item.sealed)))
    if not allowed(access.address, settings):
        return probe.Report("unreachable")
    return await probe.ask(http, item.protocol, access)


def _found(report: probe.Report, cameras: list[Camera]) -> dict[tuple[str | None, str], bool | None]:
    """What is wrong now. `None`: the recorder does not say, so an open problem stays as it is."""
    wrong: dict[tuple[str | None, str], bool | None] = {
        (None, "offline"): report.health == "unreachable",
        (None, "sign_in"): None if report.health == "unreachable" else report.health == "sign_in_refused",
        (None, "clock"): None if report.clock_offset is None else abs(report.clock_offset) >= CLOCK,
    }
    for camera in cameras:
        seen = report.channels.get(camera.channel, probe.Seen())
        wrong[(camera.id, "offline")] = seen.lost
        # Without a signal there is no picture to judge.
        wrong[(camera.id, "covered")] = None if seen.lost else seen.covered
        wrong[(camera.id, "gap")] = seen.gap
    return wrong


async def _tell(session: AsyncSession, ctx: TenantContext, recorder: CameraRecorder, now: datetime) -> None:
    due = (
        select(CameraProblem)
        .where(CameraProblem.recorder_id == recorder.id, CameraProblem.ended_at.is_(None))
        .where(CameraProblem.told_at.is_(None), CameraProblem.started_at <= now - TELL_AFTER)
    )
    problems = list(await session.scalars(due.order_by(CameraProblem.id)))
    if not problems:
        return
    for row in problems:
        row.told_at = now
    people = list(await session.scalars(_MANAGERS, {"campus": recorder.campus_id, "right": MANAGE, "now": now}))
    if not people:
        return
    for locale, body in TEXTS.items():
        template = insert(NotificationTemplate).values(
            id=new_id("ntp"),
            tenant_id=ctx.tenant_id,
            event_type=EVENT,
            channel="push",
            locale=locale,
            body=body,
            version=1,
            enabled=True,
            updated_at=now,
        )
        await session.execute(template.on_conflict_do_nothing(constraint="one_per_event_channel_locale"))
    payload = {"recipientPersonIds": people, "values": {}, "urgent": False, "channels": ["push"]}
    source = f"m92-problem-{problems[0].id}"
    await emit_event(session, ctx, event_type=EVENT, actor_id=None, correlation_id=source, payload=payload)


async def _settle(session: AsyncSession, ctx: TenantContext, item: Item, report: probe.Report, now: datetime) -> None:
    recorder = await session.scalar(select(CameraRecorder).where(CameraRecorder.id == item.id).with_for_update())
    if recorder is None or not recorder.active or recorder.access != item.sealed:
        return  # changed while it was asked: the answer is about the old one
    recorder.health, recorder.clock_offset_seconds = report.health, report.clock_offset
    if report.health == "ok":
        recorder.reports = list(report.reports)
    cameras = list(await session.scalars(select(Camera).where(Camera.recorder_id == recorder.id, Camera.active)))
    open_now = select(CameraProblem).where(CameraProblem.recorder_id == recorder.id, CameraProblem.ended_at.is_(None))
    open_rows = {(row.camera_id, row.kind): row for row in await session.scalars(open_now)}
    for (camera_id, kind), wrong in _found(report, cameras).items():
        row = open_rows.get((camera_id, kind))
        if row is not None and wrong is False:
            row.ended_at = max(now, row.started_at)
        elif row is None and wrong:
            session.add(
                CameraProblem(
                    id=new_id("cpr"),
                    tenant_id=ctx.tenant_id,
                    institution_id=recorder.institution_id,
                    campus_id=recorder.campus_id,
                    recorder_id=recorder.id,
                    camera_id=camera_id,
                    kind=kind,
                    started_at=now,
                )
            )
    await session.flush()
    await _tell(session, ctx, recorder, now)


async def check_tenant(
    sessions: Sessions, settings: Settings, cipher: FieldCipher, http: httpx2.AsyncClient, tenant: str, now: datetime
) -> int:
    ctx = TenantContext(tenant)
    async with tenant_transaction(sessions, ctx, settings, write=True) as session:
        if not await module_enabled(session, tenant, "M92"):
            return 0
        items = await _take(session, now)
    # Together, so one silent recorder does not hold up the others.
    reports = await asyncio.gather(
        *(_ask(http, cipher, settings, tenant, item) for item in items), return_exceptions=True
    )
    for item, report in zip(items, reports, strict=True):
        if isinstance(report, BaseException):  # our own keys, not the recorder
            log.warning("recorder check failed: %s", type(report).__name__)
            continue
        async with tenant_transaction(sessions, ctx, settings, write=True) as session:
            await _settle(session, ctx, item, report, now)
    return len(items)


async def check_all(sessions: Sessions, settings: Settings, now: datetime) -> int:
    if not settings.camera_networks:
        return 0
    async with sessions() as session, session.begin():
        tenants = list((await session.execute(text("SELECT * FROM nexus_audit_tenants()"))).scalars())
    total = 0
    async with (
        httpx2.AsyncClient(timeout=5.0, trust_env=False) as http,
        httpx2.AsyncClient(timeout=10.0) as inside,
    ):
        cipher = FieldCipher(HttpVault(settings, inside))
        for tenant in tenants:
            try:
                total += await check_tenant(sessions, settings, cipher, http, tenant, now)
            except ApiError:  # served from another region, or frozen
                log.debug("tenant skipped")
            except Exception as exc:  # one tenant must not stop the others
                log.warning("recorder checks failed for tenant: %s", type(exc).__name__)
    return total


async def end_problems(session: AsyncSession, now: datetime, *, recorder_id: str, camera_id: str | None = None) -> None:
    """Switched off by a person: nothing is wrong with it any more."""
    ended = update(CameraProblem).where(CameraProblem.recorder_id == recorder_id, CameraProblem.ended_at.is_(None))
    if camera_id is not None:
        ended = ended.where(CameraProblem.camera_id == camera_id)
    await session.execute(
        ended.values(ended_at=func.greatest(now, CameraProblem.started_at)).execution_options(synchronize_session=False)
    )
