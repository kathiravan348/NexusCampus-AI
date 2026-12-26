"""Dedicated readers are never ordinary doors. Identification is confined to active staff scopes."""

from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.ids import new_id
from nexus.core.permissions import Authorized, Resource
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m47.service import own_active_staff
from nexus.modules.m80.intake import Refused, in_time
from nexus.modules.m80.models import IotAccessEvent, IotDevice
from nexus.modules.m80.reader_models import ReaderLink, ReaderScan
from nexus.modules.m80.reader_schemas import AttendanceBatch, Candidate, LinkIn, LinkOut, ScanOut
from nexus.modules.online import Writer, conflict, forbidden, not_found

RIGHT = "m80.reader.supervise"
MANAGE = "m80.devices.manage"


async def people(auth: Authorized, manage: bool = True) -> dict[str, Candidate]:
    await own_active_staff(auth)
    if not auth.grants.has(RIGHT) or (manage and not auth.grants.has(MANAGE)):
        raise forbidden()
    stmt = (
        select(RoleProfile, Person.legal_name, Institution.group_id, Institution.time_zone)
        .join(Person, Person.id == RoleProfile.person_id)
        .join(Institution, Institution.id == RoleProfile.institution_id)
        .where(
            RoleProfile.kind.in_(("learner", "staff")),
            RoleProfile.status == "active",
            Person.retention_state == "active",
        )
        .order_by(Person.legal_name, RoleProfile.id)
    )
    result = {}
    for profile, name, group, zone in await auth.ctx.db.execute(stmt):
        scope = Resource(group_id=group, institution_id=profile.institution_id, campus_id=profile.campus_id)
        today = datetime.now(ZoneInfo(zone)).date()
        if profile.effective_from > today or (profile.effective_to and profile.effective_to < today):
            continue
        if auth.grants.allows(RIGHT, scope) and (not manage or auth.grants.allows(MANAGE, scope)):
            result[profile.id] = Candidate.model_validate(
                {"profile_id": profile.id, "name": name, "kind": profile.kind}
            )
    return result


async def links(auth: Authorized) -> list[LinkOut]:
    allowed = await people(auth)
    items = await auth.ctx.db.scalars(select(ReaderLink).order_by(ReaderLink.created_at.desc(), ReaderLink.id))
    return [
        LinkOut(
            id=r.id, device_id=r.device_id, name=allowed[r.profile_id].name, starts_on=r.starts_on, ends_on=r.ends_on
        )
        for r in items
        if r.profile_id in allowed
    ]


async def link(writer: Writer, body: LinkIn) -> LinkOut:
    auth = writer.auth
    person = (await people(auth)).get(body.profile_id)
    db = auth.ctx.db
    device = await db.scalar(select(IotDevice).where(IotDevice.id == body.device_id).with_for_update())
    if not person or not device or device.kind != "access_reader" or device.status != "active":
        raise not_found()
    if body.ends_on < body.starts_on or await db.scalar(
        select(IotAccessEvent.id).where(IotAccessEvent.device_id == device.id)
    ):
        raise conflict()
    if await db.scalar(
        select(ReaderLink.id).where(
            ReaderLink.device_id == device.id,
            or_(ReaderLink.machine_code == body.machine_code, ReaderLink.profile_id == body.profile_id),
            ReaderLink.starts_on <= body.ends_on,
            ReaderLink.ends_on >= body.starts_on,
        )
    ):
        raise conflict()
    row = ReaderLink(id=new_id("rl"), tenant_id=device.tenant_id, created_at=datetime.now(UTC), **body.model_dump())
    db.add(row)
    await writer.audit("attendanceReader", row.id, "deviceId", "profileId", "startsOn", "endsOn")
    return LinkOut(id=row.id, device_id=device.id, name=person.name, starts_on=row.starts_on, ends_on=row.ends_on)


async def scans(auth: Authorized, device_id: str | None = None) -> list[ScanOut]:
    allowed = await people(auth, False)
    stmt = (
        select(ReaderScan, ReaderLink.profile_id)
        .join(ReaderLink, ReaderLink.id == ReaderScan.link_id)
        .order_by(ReaderScan.received_at.desc(), ReaderScan.id)
    )
    if device_id is not None:
        stmt = stmt.where(ReaderScan.device_id == device_id, ReaderLink.profile_id.in_(allowed.keys())).limit(20)
    return [
        ScanOut.model_validate(
            {
                "id": r.id,
                "device_id": r.device_id,
                "name": allowed[pid].name,
                "direction": r.direction,
                "scanned_at": r.scanned_at,
                "received_at": r.received_at,
            }
        )
        for r, pid in await auth.ctx.db.execute(stmt)
        if pid in allowed
    ]


async def dedicated(db: AsyncSession, device_id: str) -> bool:
    return await db.scalar(select(ReaderLink.id).where(ReaderLink.device_id == device_id).limit(1)) is not None


async def accept(db: AsyncSession, device: IotDevice, batch: AttendanceBatch, now: datetime) -> list[Refused]:
    if device.kind != "access_reader" or device.status != "active" or not await dedicated(db, device.id):
        raise conflict()
    refused = []
    for index, item in enumerate(batch.records):
        reason = "unverified"
        if not in_time(item.at, now):
            reason = "time"
        elif item.result == "matched":
            matches = []
            stmt = (
                select(ReaderLink, RoleProfile, Institution.time_zone)
                .join(RoleProfile, RoleProfile.id == ReaderLink.profile_id)
                .join(Institution, Institution.id == RoleProfile.institution_id)
                .join(Person, Person.id == RoleProfile.person_id)
                .where(
                    ReaderLink.device_id == device.id,
                    ReaderLink.machine_code == item.machine_code,
                    RoleProfile.status == "active",
                    Person.retention_state == "active",
                    ReaderLink.created_at <= item.at,
                )
            )
            for link_row, profile, zone in await db.execute(stmt):
                day = item.at.astimezone(ZoneInfo(zone)).date()
                if (
                    link_row.starts_on <= day <= link_row.ends_on
                    and profile.effective_from <= day
                    and (profile.effective_to is None or day <= profile.effective_to)
                ):
                    matches.append(link_row.id)
            if len(matches) == 1:
                values = {
                    "device_id": device.id,
                    "link_id": matches[0],
                    "reference": item.reference,
                    "direction": item.direction,
                    "scanned_at": item.at,
                }
                stmt_insert = insert(ReaderScan).values(
                    id=new_id("scan"), tenant_id=device.tenant_id, received_at=now, **values
                )
                made = await db.scalar(stmt_insert.on_conflict_do_nothing().returning(ReaderScan.id))
                if made:
                    continue
                kept = await db.scalar(
                    select(ReaderScan).where(ReaderScan.device_id == device.id, ReaderScan.reference == item.reference)
                )
                if kept and all(getattr(kept, k) == v for k, v in values.items()):
                    continue
                reason = "reference"
        refused.append(Refused(kind="attendance", index=index, reason=reason))
    return refused
