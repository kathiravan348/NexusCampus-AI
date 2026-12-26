"""Compare a week of daily manual rolls and reader taps without writing to either."""

from datetime import UTC, date, datetime, timedelta
from itertools import pairwise
from zoneinfo import ZoneInfo

from sqlalchemy import or_, select

from nexus.core.entitlements import ensure_module_enabled
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m01.models import Institution
from nexus.modules.m01.places import in_places
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m15.models import ClassGroup
from nexus.modules.m17.models import AttendanceMark, AttendanceSession
from nexus.modules.m17.papers import NAMES
from nexus.modules.m17.service import READ
from nexus.modules.m80.reader_duties import held
from nexus.modules.m80.reader_models import ReaderLink, ReaderScan
from nexus.modules.online import conflict, forbidden


class Tap(Contract):
    direction: str
    scanned_at: datetime
    received_at: datetime


class Trial(Contract):
    link_id: str
    day: date
    name: str
    marks: list[str]
    taps: list[Tap]
    finding: str
    repeated: bool


def compare(link: str, name: str, day: date, marks: list[str], taps: list[Tap]) -> Trial:
    directions = [x.direction for x in taps]
    present = any(v in ("present", "late") for v in marks)
    if not marks:
        finding = "unmarked"
    elif present and "in" not in directions:
        finding = "missed"
    elif taps and not present:
        finding = "mismatch"
    else:
        finding = "agree"
    return Trial(
        link_id=link,
        name=name,
        day=day,
        marks=marks,
        taps=taps,
        finding=finding,
        repeated=any(a == b for a, b in pairwise(directions)),
    )


async def week(auth: Authorized, device_id: str, first: date) -> list[Trial]:
    db = auth.ctx.db
    if first.year < 2 or first.year > 9998:
        raise conflict()
    for module in ("M17", "M13"):
        await ensure_module_enabled(db, auth.ctx.tenant.tenant_id, module)
    if not auth.grants.has(READ) or not auth.grants.has(NAMES):
        raise forbidden()
    duty = await held(auth, device_id)
    allowed = {p.id: p.name for p in duty.people}
    last = first + timedelta(days=6)
    # Only days on roll at a class the holder may see, even if their device scope is wider.
    eligible = (
        select(
            ReaderLink,
            Learner.id,
            Enrolment.class_group_id,
            Enrolment.effective_from,
            Enrolment.effective_to,
            Institution.time_zone,
        )
        .select_from(ReaderLink)
        .join(Learner, Learner.role_profile_id == ReaderLink.profile_id)
        .join(Enrolment, Enrolment.learner_id == Learner.id)
        .join(ClassGroup, ClassGroup.id == Enrolment.class_group_id)
        .join(Institution, Institution.id == ClassGroup.institution_id)
        .where(
            ReaderLink.device_id == device_id,
            ReaderLink.id.in_(allowed.keys()),
            ReaderLink.starts_on <= last,
            ReaderLink.ends_on >= first,
            Learner.retention_state == "active",
            Enrolment.effective_from <= last,
            or_(Enrolment.effective_to.is_(None), Enrolment.effective_to >= first),
            *[in_places(auth, right, ClassGroup.institution_id, ClassGroup.campus_id) for right in (READ, NAMES)],
        )
    )
    roster: dict[tuple[str, str, date], str] = {}
    zones: dict[str, ZoneInfo] = {}
    for link, learner, group, start, end, zone in await db.execute(eligible):
        zones[link.id] = ZoneInfo(zone)
        for offset in range(7):
            day = first + timedelta(days=offset)
            if max(start, link.starts_on) <= day <= min(end or last, link.ends_on):
                roster[learner, group, day] = link.id
    if not roster:
        return []
    marks: dict[tuple[str, date], dict[str, str]] = {}
    stmt = (
        select(
            AttendanceSession.id,
            AttendanceSession.class_group_id,
            AttendanceSession.date,
            AttendanceMark.learner_id,
            AttendanceMark.status,
        )
        .join(AttendanceMark, AttendanceMark.session_id == AttendanceSession.id)
        .where(
            AttendanceSession.date.between(first, last),
            AttendanceSession.mode == "daily",
            AttendanceSession.status != "open",
            AttendanceMark.method == "manual",
            AttendanceMark.learner_id.in_({k[0] for k in roster}),
            AttendanceSession.class_group_id.in_({k[1] for k in roster}),
        )
        .order_by(AttendanceMark.marked_at, AttendanceMark.list_order)
    )
    for session, class_id, day, learner, status in await db.execute(stmt):
        if class_id and (key := roster.get((learner, class_id, day))):
            marks.setdefault((key, day), {})[session] = status
    scans: dict[tuple[str, date], list[Tap]] = {}
    days = {(link_id, k[2]) for k, link_id in roster.items()}
    start_at = datetime(first.year, first.month, first.day, tzinfo=UTC) - timedelta(days=1)
    taps = (
        select(ReaderScan)
        .where(
            ReaderScan.link_id.in_(zones.keys()),
            ReaderScan.device_id == device_id,
            ReaderScan.scanned_at >= start_at,
            ReaderScan.scanned_at < start_at + timedelta(days=9),
        )
        .order_by(ReaderScan.scanned_at, ReaderScan.id)
    )
    for tap in await db.scalars(taps):
        pair = (tap.link_id, tap.scanned_at.astimezone(zones[tap.link_id]).date())
        if pair in days:
            scans.setdefault(pair, []).append(
                Tap(direction=tap.direction, scanned_at=tap.scanned_at, received_at=tap.received_at)
            )
    return [
        compare(k, allowed[k], day, list(marks.get((k, day), {}).values()), scans.get((k, day), []))
        for k, day in sorted(marks.keys() | scans.keys(), key=lambda pair: (pair[1], pair[0]))
    ]
