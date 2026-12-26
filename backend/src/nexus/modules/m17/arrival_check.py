"""Minimal arrival exceptions, for staff who can both read and take this roll."""

from datetime import datetime, time, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import aliased

from nexus.core.entitlements import module_enabled
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m01.models import Institution
from nexus.modules.m13.models import Learner
from nexus.modules.m15.models import ClassGroup
from nexus.modules.m17.models import AttendanceMark, AttendanceSession
from nexus.modules.m52.clearance import snapshot
from nexus.modules.m52.models import BoardingScan, TransportRoute, TransportTrip
from nexus.modules.m60.models import GateLogEntry
from nexus.modules.m80.reader_models import ReaderLink, ReaderScan

Reason = Literal["arrival", "pending", "missing", "absent"]


class Gap(Contract):
    learner_id: str
    reason: Reason


def classify(status: str | None, boarded: bool, arrived: bool, opened: bool) -> Reason | None:
    if status in ("present", "late", "excused", "on_leave", "remote"):
        return None
    if arrived:
        if status == "absent":
            return "absent"
        return "pending" if opened else "missing"
    return "arrival" if boarded else None


async def compare(auth: Authorized, session: AttendanceSession, roster: set[str]) -> list[Gap]:
    db = auth.ctx.db
    tenant = auth.ctx.tenant.tenant_id
    group = await db.get(ClassGroup, session.class_group_id) if session.class_group_id else None
    if not group or not roster or not group.campus_id:
        return []
    institution = await db.get(Institution, group.institution_id)
    if not institution:
        return []
    start = datetime.combine(session.date, time.min, tzinfo=ZoneInfo(institution.time_zone))
    end = start + timedelta(days=1)
    profiles = {
        p: i
        for i, p in await db.execute(
            select(Learner.id, Learner.role_profile_id).where(
                Learner.id.in_(roster),
                Learner.retention_state == "active",
                Learner.institution_id == group.institution_id,
                Learner.campus_id == group.campus_id,
            )
        )
    }
    permitted = set(profiles.values())
    if not permitted:
        return []
    marks = {
        learner: status
        for learner, status in (
            await db.execute(
                select(AttendanceMark.learner_id, AttendanceMark.status)
                .where(
                    AttendanceMark.session_id == session.id,
                    AttendanceMark.learner_id.in_(permitted),
                    AttendanceMark.method == "manual",
                )
                .order_by(AttendanceMark.marked_at, AttendanceMark.list_order)
            )
        )
    }
    boarded: set[str] = set()
    arrived: set[str] = set()
    if await module_enabled(db, tenant, "M52"):
        stmt = (
            select(TransportTrip)
            .join(TransportRoute, TransportRoute.id == TransportTrip.route_id)
            .where(
                TransportRoute.campus_id == group.campus_id,
                TransportRoute.direction == "to_campus",
                TransportTrip.date == session.date,
                TransportTrip.status == "completed",
            )
        )
        for trip in await db.scalars(stmt):
            events = await db.execute(
                select(BoardingScan.learner_id, BoardingScan.event)
                .where(BoardingScan.trip_id == trip.id, BoardingScan.learner_id.in_(permitted))
                .order_by(BoardingScan.at, BoardingScan.id)
            )
            passengers: set[str] = set()
            for learner, event in events:
                if event == "boarded":
                    passengers.add(learner)
                if event == "absent":
                    passengers.discard(learner)
            if passengers:
                boarded.update(passengers)
                summary, confirmed = await snapshot(auth, trip)
                if summary.cleared:
                    arrived.update(confirmed & passengers)
    if await module_enabled(db, tenant, "M60"):
        correction = aliased(GateLogEntry)
        gates = select(GateLogEntry.subject_ref_id).where(
            GateLogEntry.campus_id == group.campus_id,
            GateLogEntry.subject_kind == "learner",
            GateLogEntry.direction == "in",
            GateLogEntry.at >= start,
            GateLogEntry.at < end,
            GateLogEntry.subject_ref_id.in_(profiles.keys()),
            ~select(correction.id).where(correction.corrects_entry_id == GateLogEntry.id).exists(),
        )
        arrived.update(profiles[p] for p in await db.scalars(gates) if p)
    if await module_enabled(db, tenant, "M80"):
        taps = (
            select(ReaderLink.profile_id)
            .join(ReaderScan, ReaderScan.link_id == ReaderLink.id)
            .where(
                ReaderLink.profile_id.in_(profiles.keys()),
                ReaderLink.device_id == ReaderScan.device_id,
                ReaderLink.starts_on <= session.date,
                ReaderLink.ends_on >= session.date,
                ReaderScan.direction == "in",
                ReaderScan.scanned_at >= start,
                ReaderScan.scanned_at < end,
            )
        )
        arrived.update(profiles[p] for p in await db.scalars(taps))
    return [
        Gap(learner_id=i, reason=reason)
        for i in sorted(permitted)
        if (reason := classify(marks.get(i), i in boarded, i in arrived, session.status == "open"))
    ]
