"""What waits and the first figures for each child of a guardian, or for a learner (NEX-857, D342).

The family rule decides, not a right of staff: only children this person is guardian of today, and themselves. Every
number repeats the rule of the module's own family page. No name and no reason leaves this file.
"""

from dataclasses import dataclass, replace
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import ColumnElement, and_, func, or_, select

from nexus.core.entitlements import enabled_modules
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Institution
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m17.latest import latest_mark
from nexus.modules.m17.models import AttendanceMark, AttendanceSession, LeaveRequest
from nexus.modules.m18.models import FeeInvoice
from nexus.modules.m28.home_leader import HANDED_IN
from nexus.modules.m28.schemas import ChildrenOut
from nexus.modules.m28.service import ATTENDED, CHILDREN_MAX, family_learners
from nexus.modules.m28.viewer import Viewer, viewer_of
from nexus.modules.m30.models import CourseSpace
from nexus.modules.m32.models import Assignment, AssignmentSubmission
from nexus.modules.m32.service import READ as ASSIGNMENT_READ
from nexus.modules.m66.consents import consent_states
from nexus.modules.m66.models import Trip, TripLearner, TripVersion
from nexus.modules.m66.service import FAMILY, signable
from nexus.modules.m66.service import READ as TRIPS_READ

ATTENDANCE_DAYS, WORK_AHEAD_DAYS = 30, 14


@dataclass(frozen=True)
class Child:
    id: str
    own: bool


async def _counted(v: Viewer, since: Any, late: ColumnElement[bool], *where: ColumnElement[bool]) -> Any:
    found = await v.auth.ctx.db.execute(select(func.count(), func.count().filter(late), func.min(since)).where(*where))
    return found.one()


def _entry(v: Viewer, code: str, module: str, href: str, found: tuple[int, int, Any]) -> list[dict[str, Any]]:
    count, late, oldest = found
    if count == 0:
        return []
    on: date | None = oldest.astimezone(v.zone).date() if isinstance(oldest, datetime) else oldest
    row = {"code": code, "module_id": module, "count": count, "late": late, "oldest_on": on, "href": href}
    return [row | {"urgency": "warning" if late else "info"}]


def _owed(child: Child) -> ColumnElement[bool]:
    invoice = FeeInvoice
    return and_(
        invoice.learner_id == child.id, invoice.status.in_(("issued", "part_paid")), invoice.total > invoice.paid
    )


async def _consents(v: Viewer, child: Child) -> tuple[int, int, datetime | None]:
    """Trips and events that wait for a decision this person may give, by the rule of the trip page."""
    db = v.auth.ctx.db
    if await db.scalar((await signable(v.auth)).where(Learner.id == child.id)) is None:
        return 0, 0, None
    rows = await db.execute(
        select(Trip, TripVersion.departs_at)
        .join(TripVersion, and_(TripVersion.trip_id == Trip.id, TripVersion.version == Trip.current_version))
        .join(TripLearner, TripLearner.trip_id == Trip.id)
        .where(
            TripLearner.learner_id == child.id,
            Trip.status.in_(("open_for_consent", "confirmed")),
            TripVersion.departs_at > v.now,
        )
    )
    waiting = [
        departs
        for trip, departs in rows.all()
        if (await consent_states(v.auth, trip, {child.id}))[child.id] == "missing"
    ]
    return len(waiting), 0, min(waiting, default=None)


async def _work(v: Viewer, child: Child) -> Any:
    """Assignments of the learner's own courses that still take work and have none handed in."""
    task, space, work = Assignment, CourseSpace, AssignmentSubmission
    enrolled = select(Enrolment.id).where(
        Enrolment.learner_id == child.id,
        Enrolment.status == "active",
        Enrolment.class_group_id == func.any(space.class_group_ids),
        or_(space.academic_year_id.is_(None), Enrolment.academic_year_id == space.academic_year_id),
    )
    latest = (
        select(work.status)
        .where(
            work.assignment_id == task.id,
            or_(work.learner_id == child.id, work.group_learner_ids.any_() == child.id),
        )
        .order_by(work.attempt.desc())
        .limit(1)
        .correlate(task)
        .scalar_subquery()
    )
    return await _counted(
        v,
        task.due_at,
        task.due_at < v.now,
        task.status == "published",
        task.open_at <= v.now,
        task.due_at < v.now + timedelta(days=WORK_AHEAD_DAYS),
        or_(task.late_until.is_(None), task.late_until >= v.now),
        select(space.id)
        .where(space.id == task.course_space_id, space.status == "published", enrolled.exists())
        .correlate(task)
        .exists(),
        or_(latest.is_(None), latest.in_(("draft", "resubmission_requested"))),
    )


async def _attendance(v: Viewer, child: Child) -> float | None:
    session, mark = AttendanceSession, AttendanceMark
    marks, attended = (
        await v.auth.ctx.db.execute(
            select(func.count(), func.count().filter(mark.status.in_(ATTENDED)))
            .select_from(mark)
            .join(session, session.id == mark.session_id)
            .where(
                mark.learner_id == child.id,
                session.status.in_(HANDED_IN),
                session.date > v.today - timedelta(days=ATTENDANCE_DAYS),
                session.date <= v.today,
                latest_mark(),
            )
        )
    ).one()
    return attended / marks * 100 if marks else None


async def _child(v: Viewer, child: Child, on: frozenset[str]) -> dict[str, Any]:
    grants = v.auth.grants
    checked: list[str] = []
    waiting: list[dict[str, Any]] = []
    figures: list[dict[str, Any]] = []

    def check(code: str, module: str, href: str, found: Any) -> None:
        checked.append(code)
        waiting.extend(_entry(v, code, module, href, found))

    def figure(code: str, module: str, value: float, unit: str, href: str) -> None:
        currency = v.currency if unit == "minor_units" else None
        row = {"code": code, "module_id": module, "value": value, "unit": unit, "currency": currency, "href": href}
        figures.append(row | {"previous": None, "on": None, "missing": 0})

    if "M18" in on:
        due = FeeInvoice.due_on
        check("feesDue", "M18", "/fees", await _counted(v, due, due < v.today, _owed(child)))
    if "M66" in on and grants.has(TRIPS_READ) and grants.has(FAMILY):
        check("tripConsents", "M66", "/campus/trips", await _consents(v, child))
    if child.own and "M32" in on and grants.has(ASSIGNMENT_READ):
        check("assignmentsDue", "M32", "/teaching/assignments", await _work(v, child))
    if "M17" in on:
        leave = LeaveRequest
        own = (leave.learner_id == child.id, leave.status == "pending")
        check("leaveWaiting", "M17", "/attendance", await _counted(v, leave.from_, leave.from_ < v.today, *own))
        share = await _attendance(v, child)
        if share is not None:
            figure("childAttendance", "M17", share, "percent", "/attendance")
    if "M18" in on:
        owed = select(func.coalesce(func.sum(FeeInvoice.total - FeeInvoice.paid), 0)).where(
            _owed(child), FeeInvoice.currency == v.currency
        )
        figure("feesOpen", "M18", int(await v.auth.ctx.db.scalar(owed) or 0), "minor_units", "/fees")
    waiting.sort(key=lambda row: row["late"] == 0)
    return {"learner_id": child.id, "waiting": waiting, "checked": checked, "figures": figures}


async def children(auth: Authorized, now: datetime | None = None) -> ChildrenOut:
    """Empty for staff and leaders: their home is about work, also when they are parents here (as `/me/home`)."""
    now = now or datetime.now(UTC)
    family = await family_learners(auth)
    if not family:
        return ChildrenOut(children=[], generated_at=now)
    db = auth.ctx.db
    viewer = await viewer_of(auth, now)
    on = await enabled_modules(db, auth.ctx.tenant.tenant_id)
    rows = await db.execute(
        select(Learner.id, Learner.person_id, Institution.time_zone, Institution.currency)
        .join(Institution, Institution.id == Learner.institution_id)
        .where(Learner.id.in_(family[:CHILDREN_MAX]))
        .order_by(Learner.id)
    )
    found = []
    for learner_id, person_id, zone, currency in rows.all():
        at_school = replace(viewer, zone=ZoneInfo(zone), currency=currency)
        found.append(await _child(at_school, Child(learner_id, person_id == auth.ctx.person_id), on))
    return ChildrenOut.model_validate({"children": found, "generated_at": now})
