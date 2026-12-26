"""Dashboards of HR, payroll, staff time, stock, purchasing and the service desk (NEX-862)."""

from collections.abc import Awaitable, Callable
from datetime import timedelta

from sqlalchemy import ColumnElement, Select, and_, func, null, or_, select

from nexus.modules.m01.models import Institution
from nexus.modules.m01.places import in_places
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m28.home_parts import Dashboard, Figure, Found
from nexus.modules.m28.module_core import count
from nexus.modules.m28.viewer import Viewer
from nexus.modules.m47.models import OnboardingTask, Position, StaffEmployment
from nexus.modules.m48.models import PayRun
from nexus.modules.m49.models import StaffAttendanceDay, StaffLeaveRequest
from nexus.modules.m57.models import Asset, InventoryStore, StockItem, StockLevel
from nexus.modules.m58.models import PurchaseOrder, PurchaseRequisition, VendorInvoice
from nexus.modules.m63.models import ServiceCatalogueItem, ServiceRequest
from nexus.modules.m63.service import visible_requests

CONTRACT_DAYS, PAY_DAYS = 30, 7
HR, PAYROLL, TIME = "/people/hr", "/people/payroll", "/people/time"
STOCK, PURCHASING, DESK = "/operations/inventory", "/operations/procurement", "/operations/service-desk"
STAFF_READ, PAYROLL_READ, LEAVE_APPROVE = "m47.staff.read", "m48.payroll.read", "m49.leave.approve"
TIME_MANAGE, STOCK_READ, BUY_MANAGE = "m49.policy.manage", "m57.inventory.read", "m58.procurement.manage"
INVOICE_MATCH, DESK_MANAGE = "m58.invoice.match", "m63.ticket.manage"
type Find = Callable[[Viewer, str], Awaitable[Found | None]]


def _staff(v: Viewer, right: str) -> Select[str]:
    """Staff profiles at a place of the right, by the rule of M47."""
    here = in_places(v.auth, right, RoleProfile.institution_id, RoleProfile.campus_id)
    return select(RoleProfile.id).where(RoleProfile.kind == "staff", here)


def _whole(find: Find) -> Find:
    """Rows that know only their institution: no number for a person whose right is for one campus, never a wrong 0."""

    async def found(v: Viewer, right: str) -> Found | None:
        whole = select(Institution.id).where(in_places(v.auth, right, Institution.id, null())).limit(1)
        return None if await v.auth.ctx.db.scalar(whole) is None else await find(v, right)

    return found


async def _staff_active(v: Viewer, right: str) -> Found:
    here = StaffEmployment.staff_profile_id.in_(_staff(v, right))
    return await count(v, StaffEmployment.status.in_(("active", "on_notice")), here)


async def _contracts_ending(v: Viewer, right: str) -> Found:
    ends = StaffEmployment.end_date.between(v.today, v.today + timedelta(days=CONTRACT_DAYS))
    here = StaffEmployment.staff_profile_id.in_(_staff(v, right))
    return await count(v, StaffEmployment.status != "left", ends, here)


async def _positions_open(v: Viewer, right: str) -> Found:
    here = in_places(v.auth, right, Position.institution_id, Position.campus_id)
    return await count(v, Position.status == "open", Position.filled_count < Position.headcount, here)


async def _joining_tasks(v: Viewer, right: str) -> Found:
    current = select(StaffEmployment.id).where(
        StaffEmployment.status != "left", StaffEmployment.staff_profile_id.in_(_staff(v, right))
    )
    return await count(v, OnboardingTask.done_at.is_(None), OnboardingTask.staff_employment_id.in_(current))


def _pay_runs(*status: str) -> Find:
    async def find(v: Viewer, right: str) -> Found:
        return await count(v, PayRun.status.in_(status), in_places(v.auth, right, PayRun.institution_id, null()))

    return _whole(find)


async def _leave_to_decide(v: Viewer, right: str) -> Found:
    here = StaffLeaveRequest.staff_profile_id.in_(_staff(v, right))
    return await count(v, StaffLeaveRequest.status == "pending", here)


async def _on_leave(v: Viewer, right: str) -> Found:
    leave = StaffLeaveRequest
    people = select(func.count(leave.staff_profile_id.distinct())).where(
        leave.status == "approved", leave.from_ <= v.today, leave.to >= v.today
    )
    here = leave.staff_profile_id.in_(_staff(v, right))
    return Found(int(await v.auth.ctx.db.scalar(people.where(here)) or 0))


async def _absent(v: Viewer, right: str) -> Found:
    day = StaffAttendanceDay
    return await count(v, day.date == v.today, day.status == "absent", day.staff_profile_id.in_(_staff(v, right)))


def _stock(empty: bool) -> Find:
    level, item = StockLevel, StockItem

    async def find(v: Viewer, right: str) -> Found:
        stores = select(InventoryStore.id).where(
            InventoryStore.active, in_places(v.auth, right, InventoryStore.institution_id, null())
        )
        short = select(item.id).where(item.id == level.stock_item_id, item.active, level.on_hand < item.reorder_level)
        less = (
            and_(level.on_hand == 0, level.stock_item_id.in_(select(item.id).where(item.active)))
            if empty
            else short.exists()
        )
        return await count(v, level.store_id.in_(stores), less)

    return _whole(find)


async def _assets_repair(v: Viewer, right: str) -> Found:
    return await count(v, Asset.status == "under_repair", in_places(v.auth, right, Asset.institution_id, null()))


async def _requests(v: Viewer, right: str) -> Found:
    here = in_places(v.auth, right, PurchaseRequisition.institution_id, null())
    return await count(v, PurchaseRequisition.status == "submitted", here)


def _orders_at(v: Viewer, right: str) -> ColumnElement[bool]:
    return in_places(v.auth, right, PurchaseOrder.institution_id, null())


async def _orders(v: Viewer, right: str) -> Found:
    return await count(v, PurchaseOrder.status.in_(("issued", "partially_received")), _orders_at(v, right))


async def _invoices_check(v: Viewer, right: str) -> Found:
    here = VendorInvoice.purchase_order_id.in_(select(PurchaseOrder.id).where(_orders_at(v, right)))
    return await count(v, VendorInvoice.status.in_(("received", "mismatch")), here)


async def _invoices_pay(v: Viewer, right: str) -> Found:
    here = VendorInvoice.purchase_order_id.in_(select(PurchaseOrder.id).where(_orders_at(v, right)))
    soon = VendorInvoice.due_date <= v.today + timedelta(days=PAY_DAYS)
    return await count(v, VendorInvoice.status.in_(("matched", "approved")), soon, here)


def _tickets(v: Viewer, right: str) -> list[ColumnElement[bool]]:
    """The list of M63, which leaves out grievances against this person; services of other places do not count."""
    seen = visible_requests(v.auth).with_only_columns(ServiceRequest.id)
    service = ServiceCatalogueItem
    elsewhere = select(service.id).where(
        service.institution_id.is_not(None), ~in_places(v.auth, right, service.institution_id, null())
    )
    item = ServiceRequest.catalogue_item_id
    return [
        ServiceRequest.status.in_(("open", "in_progress", "waiting")),
        ServiceRequest.id.in_(seen),
        or_(item.is_(None), item.not_in(elsewhere)),
    ]


async def _tickets_open(v: Viewer, right: str) -> Found:
    return await count(v, *_tickets(v, right))


async def _tickets_late(v: Viewer, right: str) -> Found:
    return await count(v, *_tickets(v, right), ServiceRequest.due_by < v.now)


async def _tickets_no_owner(v: Viewer, right: str) -> Found:
    return await count(v, *_tickets(v, right), ServiceRequest.assigned_to_staff_profile_id.is_(None))


def _figure(code: str, module: str, right: str, href: str, find: Find) -> Figure:
    return Figure(code, module, right, "count", href, find)


OFFICE: dict[str, Dashboard] = {
    "M47": Dashboard(
        (
            _figure("staffActive", "M47", STAFF_READ, HR, _staff_active),
            _figure("positionsOpen", "M47", STAFF_READ, HR, _positions_open),
            _figure("joiningTasks", "M47", STAFF_READ, HR, _joining_tasks),
            _figure("contractsEnding", "M47", STAFF_READ, HR, _contracts_ending),
        )
    ),
    "M48": Dashboard(
        (
            _figure("payRunsOpen", "M48", PAYROLL_READ, PAYROLL, _pay_runs("draft", "calculated")),
            _figure("payRunsToPay", "M48", PAYROLL_READ, PAYROLL, _pay_runs("approved")),
        )
    ),
    "M49": Dashboard(
        (
            _figure("leaveToDecide", "M49", LEAVE_APPROVE, TIME, _leave_to_decide),
            _figure("staffOnLeave", "M49", LEAVE_APPROVE, TIME, _on_leave),
            _figure("staffAbsent", "M49", TIME_MANAGE, TIME, _absent),
        )
    ),
    "M57": Dashboard(
        (
            _figure("stockLow", "M57", STOCK_READ, STOCK, _stock(empty=False)),
            _figure("stockOut", "M57", STOCK_READ, STOCK, _stock(empty=True)),
            _figure("assetsRepair", "M57", STOCK_READ, STOCK, _whole(_assets_repair)),
        )
    ),
    "M58": Dashboard(
        (
            _figure("requestsToDecide", "M58", BUY_MANAGE, PURCHASING, _whole(_requests)),
            _figure("ordersWaiting", "M58", BUY_MANAGE, PURCHASING, _whole(_orders)),
            _figure("invoicesToCheck", "M58", INVOICE_MATCH, PURCHASING, _whole(_invoices_check)),
            _figure("invoicesToPay", "M58", INVOICE_MATCH, PURCHASING, _whole(_invoices_pay)),
        )
    ),
    "M63": Dashboard(
        (
            _figure("ticketsOpen", "M63", DESK_MANAGE, DESK, _tickets_open),
            _figure("ticketsLate", "M63", DESK_MANAGE, DESK, _tickets_late),
            _figure("ticketsNoOwner", "M63", DESK_MANAGE, DESK, _tickets_no_owner),
        )
    ),
}
