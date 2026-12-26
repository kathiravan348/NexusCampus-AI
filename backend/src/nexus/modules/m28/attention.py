"""What waits for the signed-in person (NEX-852, D341): counts of work they may do, at the places of that right.

Every source repeats the rule of its module's own list and decision, so the number never says more than the page
behind it. No name, reason or record id leaves this file. Health and safeguarding work is left out on purpose.
"""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import ColumnElement, Select, and_, false, func, or_, select, true

from nexus.core.entitlements import enabled_modules
from nexus.core.permissions import Authorized
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m06.models import DataSubjectRequest
from nexus.modules.m12.models import Application
from nexus.modules.m12.places import applications_at
from nexus.modules.m15.models import ClassGroup, SubjectOffering
from nexus.modules.m15.places import classes_at, learners_at, offerings_at
from nexus.modules.m16.models import TimetableSlot
from nexus.modules.m17.models import AttendanceSession, LeaveRequest
from nexus.modules.m17.places import sessions_at
from nexus.modules.m18.models import FeeInvoice, FeeRefund
from nexus.modules.m18.places import payments_within
from nexus.modules.m20.models import Assessment
from nexus.modules.m22.models import ReportCard
from nexus.modules.m28.schemas import AttentionEntryOut, AttentionOut
from nexus.modules.m28.service import DASHBOARDS_READ, first_institution
from nexus.modules.m29.models import LessonPlan
from nexus.modules.m49.models import StaffLeaveRequest
from nexus.modules.m53.models import OutPass
from nexus.modules.m58.models import PurchaseRequisition
from nexus.modules.m59.models import MaintenanceTicket
from nexus.modules.m63.service import visible_requests

#: Older unfinished registers are history, not work for today.
REGISTER_DAYS = 14
#: Late here means a legal date has passed or a child is not back.
CRITICAL = frozenset({"dataRequests", "boardersLate"})


@dataclass(frozen=True)
class Viewer:
    auth: Authorized
    staff_ids: list[str]
    leader: bool
    now: datetime
    zone: ZoneInfo

    @property
    def today(self) -> date:
        return self.now.astimezone(self.zone).date()


@dataclass(frozen=True)
class Waiting:
    """Rows that wait, the column that says since when, and which of them are late."""

    where: ColumnElement[bool]
    since: Any
    late: ColumnElement[bool]


@dataclass(frozen=True)
class Source:
    code: str
    module: str
    right: str
    href: str
    find: Callable[[Viewer], Waiting]


def _learner_leave(v: Viewer) -> Waiting:
    here = LeaveRequest.learner_id.in_(learners_at(v.auth, "m17.leave.decide"))
    return Waiting(and_(LeaveRequest.status == "pending", here), LeaveRequest.from_, LeaveRequest.from_ <= v.today)


def own_sessions(staff_ids: list[str]) -> ColumnElement[bool]:
    """Sessions these staff take themselves, of their timetable slots or of the classes they lead."""
    slots = select(TimetableSlot.id).where(TimetableSlot.published, TimetableSlot.staff_profile_ids.overlap(staff_ids))
    homerooms = select(ClassGroup.id).where(ClassGroup.homeroom_staff_profile_id.in_(staff_ids))
    return or_(
        AttendanceSession.taken_by_staff_profile_id.in_(staff_ids),
        AttendanceSession.timetable_slot_id.in_(slots),
        AttendanceSession.class_group_id.in_(homerooms),
    )


def _registers(v: Viewer) -> Waiting:
    session = AttendanceSession
    where = and_(
        session.status == "open",
        session.date >= v.today - timedelta(days=REGISTER_DAYS),
        session.date <= v.today,
        session.id.in_(sessions_at(v.auth, "m17.attendance.mark")),
        true() if v.leader else own_sessions(v.staff_ids),
    )
    return Waiting(where, session.date, session.date < v.today)


def _overdue_fees(v: Viewer) -> Waiting:
    where = and_(
        FeeInvoice.status.in_(("issued", "part_paid")),
        FeeInvoice.total > FeeInvoice.paid,
        FeeInvoice.due_on < v.today,
        FeeInvoice.learner_id.in_(learners_at(v.auth, "m18.fees.read")),
    )
    return Waiting(where, FeeInvoice.due_on, true())


def _refunds(v: Viewer) -> Waiting:
    invoices = select(FeeInvoice.id).where(FeeInvoice.learner_id.in_(learners_at(v.auth, "m18.fees.manage")))
    here = FeeRefund.payment_id.in_(payments_within(invoices))
    return Waiting(and_(FeeRefund.status == "requested", here), FeeRefund.created_at, false())


def _applications(v: Viewer) -> Waiting:
    here = Application.id.in_(applications_at(v.auth, "m12.admissions.manage"))
    open_ = Application.status.in_(("submitted", "under_review"))
    return Waiting(and_(open_, here), Application.submitted_at, false())


def _marks(v: Viewer) -> Waiting:
    offerings = offerings_at(v.auth, "m20.marks.enter")
    if not v.leader:
        offerings = offerings.where(SubjectOffering.staff_profile_ids.overlap(v.staff_ids))
    where = and_(
        Assessment.status.in_(("open", "marking")),
        Assessment.due_on < v.today,
        Assessment.subject_offering_id.in_(offerings),
    )
    return Waiting(where, Assessment.due_on, true())


def _report_cards(v: Viewer) -> Waiting:
    right = "m22.reports.publish"
    old = and_(ReportCard.class_group_id.is_(None), ReportCard.learner_id.in_(learners_at(v.auth, right)))
    here = or_(ReportCard.class_group_id.in_(classes_at(v.auth, right)), old)
    return Waiting(and_(ReportCard.status == "approved", here), ReportCard.updated_at, false())


def _lesson_plans(v: Viewer) -> Waiting:
    where = and_(LessonPlan.status == "submitted", LessonPlan.staff_profile_id.not_in(v.staff_ids))
    return Waiting(where, LessonPlan.lesson_date, func.coalesce(LessonPlan.lesson_date <= v.today, false()))


def _staff_leave(v: Viewer) -> Waiting:
    leave = StaffLeaveRequest
    where = and_(leave.status == "pending", leave.staff_profile_id.not_in(v.staff_ids))
    return Waiting(where, leave.from_, leave.from_ <= v.today)


def _purchases(v: Viewer) -> Waiting:
    return Waiting(PurchaseRequisition.status == "submitted", PurchaseRequisition.submitted_at, false())


def _repairs(v: Viewer) -> Waiting:
    return Waiting(MaintenanceTicket.status == "open", MaintenanceTicket.reported_at, false())


def _service_requests(v: Viewer) -> Waiting:
    row = visible_requests(v.auth).subquery()
    return Waiting(row.c.status.in_(("open", "in_progress")), row.c.created_at, row.c.due_by < v.now)


def _out_passes(v: Viewer) -> Waiting:
    return Waiting(OutPass.status == "requested", OutPass.leave_at, OutPass.leave_at < v.now)


def _boarders_late(v: Viewer) -> Waiting:
    where = and_(OutPass.status.in_(("out", "overdue")), OutPass.return_by < v.now)
    return Waiting(where, OutPass.return_by, true())


def _data_requests(v: Viewer) -> Waiting:
    request = DataSubjectRequest
    return Waiting(request.status.in_(("received", "in_progress")), request.due_at, request.due_at < v.now)


SOURCES = (
    Source("boardersLate", "M53", "m53.outpass.approve", "/campus/hostel", _boarders_late),
    Source("dataRequests", "M06", "m06.request.manage", "/privacy", _data_requests),
    Source("registers", "M17", "m17.attendance.mark", "/attendance", _registers),
    Source("learnerLeave", "M17", "m17.leave.decide", "/attendance/leave", _learner_leave),
    Source("marks", "M20", "m20.marks.enter", "/gradebook", _marks),
    Source("reportCards", "M22", "m22.reports.publish", "/report-cards", _report_cards),
    Source("lessonPlans", "M29", "m29.lessonplan.review", "/teaching/curriculum", _lesson_plans),
    Source("applications", "M12", "m12.admissions.manage", "/admissions", _applications),
    Source("overdueFees", "M18", "m18.fees.read", "/fees", _overdue_fees),
    Source("refunds", "M18", "m18.fees.manage", "/fees", _refunds),
    Source("staffLeave", "M49", "m49.leave.approve", "/people/time", _staff_leave),
    Source("outPasses", "M53", "m53.outpass.approve", "/campus/hostel", _out_passes),
    Source("purchases", "M58", "m58.procurement.manage", "/operations/procurement", _purchases),
    Source("repairs", "M59", "m59.facility.manage", "/operations/facilities", _repairs),
    Source("serviceRequests", "M63", "m63.ticket.manage", "/operations/service-desk", _service_requests),
)
_RANK = {"critical": 0, "warning": 1, "info": 2}


async def _entry(v: Viewer, source: Source) -> AttentionEntryOut | None:
    waiting = source.find(v)
    totals: Select[Any] = select(func.count(), func.count().filter(waiting.late), func.min(waiting.since)).where(
        waiting.where
    )
    count, late, oldest = (await v.auth.ctx.db.execute(totals)).one()
    if count == 0:
        return None
    if isinstance(oldest, datetime):
        oldest = oldest.astimezone(v.zone).date()
    urgency = "info" if late == 0 else "critical" if source.code in CRITICAL else "warning"
    return AttentionEntryOut.model_validate(
        {
            "code": source.code,
            "module_id": source.module,
            "count": count,
            "late": late,
            "oldest_on": oldest,
            "urgency": urgency,
            "href": source.href,
        }
    )


async def attention(auth: Authorized, now: datetime | None = None) -> AttentionOut:
    db, now = auth.ctx.db, now or datetime.now(UTC)
    staff = await db.scalars(
        select(RoleProfile.id).where(RoleProfile.person_id == auth.ctx.person_id, RoleProfile.kind == "staff")
    )
    viewer = Viewer(
        auth=auth,
        staff_ids=list(staff),
        leader=auth.grants.has(DASHBOARDS_READ),
        now=now,
        zone=ZoneInfo((await first_institution(auth)).time_zone),
    )
    on = await enabled_modules(db, auth.ctx.tenant.tenant_id)
    mine = [source for source in SOURCES if source.module in on and auth.grants.has(source.right)]
    found = [entry for source in mine if (entry := await _entry(viewer, source)) is not None]
    entries = sorted(found, key=lambda entry: _RANK[entry.urgency])
    checked = [source.code for source in mine]
    return AttentionOut.model_validate({"entries": entries, "checked": checked, "generated_at": now})
