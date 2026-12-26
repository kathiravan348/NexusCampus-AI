"""Reader responsibility is evaluated against live staffing, grants and device assignments."""

from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import select

from nexus.core.events import emit_event
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized, Resource, load_grants
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import RoleProfile, User
from nexus.modules.m47.service import own_active_staff
from nexus.modules.m52.family import ensure_push_templates
from nexus.modules.m80 import readers
from nexus.modules.m80.duty_models import Duty
from nexus.modules.m80.duty_schemas import Change, Choice, Rota, Summary
from nexus.modules.m80.models import IotDevice
from nexus.modules.m80.reader_models import ReaderLink, ReaderScan
from nexus.modules.online import Writer, conflict, forbidden, not_found

EVENT = "m80.readerDuty.changed"
TEXTS = {
    "en": "Reader duty changed. Check Smart campus for details.",
    "hi": "रीडर की ज़िम्मेदारी बदली है। विवरण स्मार्ट परिसर में देखें।",
    "ta": "வாசிப்புக் கருவியின் பொறுப்பு மாறியது. விவரங்களுக்கு ஸ்மார்ட் வளாகத்தைப் பார்க்கவும்.",
}


async def _state(auth: Authorized, device: IotDevice) -> tuple[Rota, Duty | None, str] | None:
    db = auth.ctx.db
    links = list(await db.scalars(select(ReaderLink).where(ReaderLink.device_id == device.id)))
    if not links:
        return None
    resources = set(entry.profile_id for entry in links)
    stmt = (
        select(RoleProfile, Institution)
        .join(Institution, Institution.id == RoleProfile.institution_id)
        .where(RoleProfile.id.in_(resources))
    )
    scopes = [
        (Resource(group_id=i.group_id, institution_id=i.id, campus_id=p.campus_id), i.time_zone)
        for p, i in await db.execute(stmt)
    ]
    if not scopes or not all(auth.grants.allows(readers.RIGHT, s) for s, _ in scopes):
        return None
    manage = all(auth.grants.allows(readers.MANAGE, s) for s, _ in scopes)
    recent = list(
        await db.scalars(select(Duty).where(Duty.device_id == device.id).order_by(Duty.version.desc()).limit(10))
    )
    last = recent[0] if recent else None
    me = await own_active_staff(auth)
    if not manage and (not last or me not in [last.holder_id, *last.backups]):
        return None
    allowed = await readers.people(auth, False)
    eligible: dict[str, Choice] = {}
    staff = (
        select(RoleProfile, User.id)
        .join(User, User.person_id == RoleProfile.person_id)
        .where(RoleProfile.kind == "staff", User.status == "active", RoleProfile.id.in_(allowed.keys()))
    )
    for profile, uid in await db.execute(staff):
        if not all(
            profile.institution_id == s.institution_id
            and (profile.campus_id is None or profile.campus_id == s.campus_id)
            for s, _ in scopes
        ):
            continue
        grants = await load_grants(db, uid, datetime.now(ZoneInfo(scopes[0][1])).date())
        if all(grants.allows(readers.RIGHT, s) for s, _ in scopes):
            eligible[profile.id] = Choice(id=profile.id, name=allowed[profile.id].name)
    if not manage and me not in eligible:
        return None
    mine = last is not None and me == last.holder_id and me in eligible
    people = {
        entry.id: Choice(id=entry.id, name=allowed[entry.profile_id].name)
        for entry in links
        if entry.profile_id in allowed
    }
    result = Rota(
        device_id=device.id,
        name=device.name,
        version=last.version if last else 0,
        holder=eligible.get(last.holder_id) if last else None,
        backups=[eligible[k] for k in last.backups if k in eligible] if last else [],
        candidates=list(eligible.values()) if manage else [],
        mine=mine,
        manage=manage,
        can_take=last is not None and me in last.backups and me in eligible,
        people=list(people.values()) if mine else [],
        scans=await readers.scans(auth, device.id) if mine else [],
        recent=[
            Summary(
                id=r.id,
                version=r.version,
                action=r.action,
                changed_at=r.changed_at,
                day=r.day,
                subject=people[r.link_id].name if mine and r.link_id in people else None,
            )
            for r in recent
        ],
    )
    return result, last, me


async def listing(auth: Authorized) -> list[Rota]:
    stmt = (
        select(IotDevice).where(IotDevice.kind == "access_reader", IotDevice.status == "active").order_by(IotDevice.id)
    )
    return [state[0] for d in await auth.ctx.db.scalars(stmt) if (state := await _state(auth, d))]


async def change(writer: Writer, data: Change) -> Summary:
    auth = writer.auth
    ctx = auth.ctx
    db = ctx.db
    device = await db.scalar(
        select(IotDevice)
        .where(IotDevice.id == data.device_id, IotDevice.kind == "access_reader", IotDevice.status == "active")
        .with_for_update()
    )
    if not device or not (state := await _state(auth, device)):
        raise not_found()
    rota, last, me = state
    if data.version != rota.version:
        raise conflict()
    action = data.action
    target = data.target_id
    review = action in ("wrong", "missed")
    if (not review and (data.link_id or data.day)) or (action != "assign" and data.backups):
        raise conflict()
    if action == "assign":
        if not rota.manage or not target:
            raise forbidden()
        team = [target, *data.backups]
        if len(team) != len(set(team)) or not set(team) <= {c.id for c in rota.candidates}:
            raise conflict()
        admin, holder, backups = me, target, data.backups
    else:
        if not last:
            raise conflict()
        admin, holder, backups = last.admin_id, last.holder_id, last.backups
        if action == "takeover":
            if not rota.can_take or target:
                raise forbidden()
            holder = me
        elif action == "handover":
            if not rota.mine or not target or target not in {b.id for b in rota.backups}:
                raise forbidden()
            holder = target
        else:
            if not rota.mine or target or not data.day or data.link_id not in {c.id for c in rota.people}:
                raise forbidden()
            stmt = (
                select(ReaderLink, Institution.time_zone)
                .join(RoleProfile, RoleProfile.id == ReaderLink.profile_id)
                .join(Institution, Institution.id == RoleProfile.institution_id)
                .where(ReaderLink.id == data.link_id, ReaderLink.device_id == device.id)
            )
            link, zone = (await db.execute(stmt)).one()
            if data.day > datetime.now(ZoneInfo(zone)).date() or not link.starts_on <= data.day <= link.ends_on:
                raise conflict()
            if action == "wrong":
                scans = await db.scalars(select(ReaderScan.scanned_at).where(ReaderScan.link_id == link.id))
                if not any(t.astimezone(ZoneInfo(zone)).date() == data.day for t in scans):
                    raise conflict()
        if not review:
            backups = [last.holder_id, *(k for k in backups if k != holder)]
    row = Duty(
        id=new_id("rd"),
        tenant_id=device.tenant_id,
        device_id=device.id,
        version=data.version + 1,
        actor_id=me,
        admin_id=admin,
        holder_id=holder,
        backups=backups,
        action=action,
        link_id=data.link_id,
        day=data.day,
        changed_at=datetime.now(UTC),
    )
    db.add(row)
    await db.flush()
    await writer.audit("readerDuty", row.id, "action", "holderId", "backups", "linkId", "day", "version")
    if not review:
        team = [admin, holder, *([last.admin_id, last.holder_id] if last else [])]
        recipients = sorted(set(await db.scalars(select(RoleProfile.person_id).where(RoleProfile.id.in_(team)))))
        await ensure_push_templates(writer, EVENT, TEXTS)
        await emit_event(
            db,
            ctx.tenant,
            event_type=EVENT,
            event_id=row.id,
            actor_id=ctx.user_id,
            correlation_id=row.id,
            payload={"recipientPersonIds": recipients, "channels": ["push"]},
        )
    return Summary(
        id=row.id,
        version=row.version,
        action=action,
        changed_at=row.changed_at,
        day=data.day,
        subject=next((p.name for p in rota.people if p.id == data.link_id), None),
    )


async def held(auth: Authorized, device_id: str) -> Rota:
    device = await auth.ctx.db.get(IotDevice, device_id)
    if not device or device.kind != "access_reader" or device.status != "active":
        raise not_found()
    state = await _state(auth, device)
    if not state or not state[0].mine:
        raise not_found()
    return state[0]
