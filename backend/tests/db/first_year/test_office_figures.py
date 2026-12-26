"""The dashboards of the staff and office modules (NEX-862): staff of the own places, no wrong 0, no own grievance."""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Connection, create_engine, insert, select, text

from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m47.models import OnboardingTask, Position, StaffEmployment
from nexus.modules.m48.models import PayRun
from nexus.modules.m49.models import LeaveType, StaffAttendanceDay, StaffLeaveRequest
from nexus.modules.m57.models import Asset, InventoryStore, StockItem, StockLevel
from nexus.modules.m58.models import PurchaseOrder, PurchaseRequisition, Vendor, VendorInvoice
from nexus.modules.m63.models import ServiceCatalogueItem, ServiceRequest
from tests.db.conftest import DbUrls
from tests.db.first_year.school import TODAY, School, provision, set_up
from tests.db.first_year.test_module_figures import shown
from tests.db.first_year.test_places import reader
from tests.fake_keycloak import FakeKeycloak

RIGHTS = ["m47.staff.read", "m48.payroll.read", "m49.leave.approve", "m49.policy.manage", "m57.inventory.read"]
RIGHTS += ["m58.procurement.manage", "m58.invoice.match", "m63.ticket.manage"]
MODULES = ("M47", "M48", "M49", "M57", "M58", "M63")
DAY = timedelta(days=1)
SEALED = "v1:1:QUJD:QUJD"


def _office(conn: Connection, s: School, head: str, boss: str) -> None:
    def add(model: Any, **values: Any) -> None:
        conn.execute(insert(model).values(tenant_id=s.tenant, **values))

    place = {"institution_id": s.id}
    money = {"currency": "INR"}
    for n, (level, status) in enumerate(((5, "active"), (5, "active"), (0, "active"))):
        add(StockItem, id=f"of-i{n}", sku=f"SKU-{n}", name="Pens", unit="box", reorder_level=level, reorder_quantity=5,
            unit_cost=100, active=status == "active", **money)  # fmt: skip
    add(InventoryStore, id="of-store", name="Store", code="MAIN", active=True, **place)
    for n, left in enumerate((0, 3, 9)):  # one ran out, one is low, one is fine
        add(StockLevel, store_id="of-store", stock_item_id=f"of-i{n}", on_hand=left)
    asset = {"category": "it", "purchase_cost": 100, "depreciation_method": "none", "residual_value": 0}
    add(Asset, id="of-a", tag="AST-1", name="Printer", purchased_on=TODAY, status="under_repair", **asset, **place,
        **money)  # fmt: skip
    lines = [{"lineNo": 1, "description": "Pens", "stockItemId": None, "quantity": 1, "estimatedUnitPrice": 100}]
    asked = {"requested_by_staff_profile_id": head, "purpose": "Class", "lines": lines, **place, **money}
    now = datetime.now(UTC)
    add(PurchaseRequisition, id="of-r1", number="PR-MAIN-001", status="submitted", submitted_at=now, **asked)
    done = {"submitted_at": now, "decided_by_staff_profile_id": boss, "decided_at": now}
    add(PurchaseRequisition, id="of-r2", number="PR-MAIN-002", status="approved", **done, **asked)
    add(Vendor, id="of-v", name="Vendor", code="VEN1", status="active")
    order = [{"lineNo": 1, "description": "Pens", "stockItemId": None, "quantity": 1, "unitPrice": 100}]
    add(PurchaseOrder, id="of-o", number="PO-MAIN-001", requisition_id="of-r2", vendor_id="of-v", status="issued",
        lines=order, total_amount=100, issued_by_staff_profile_id=head, issued_at=now, **place, **money)  # fmt: skip
    bill = {"vendor_id": "of-v", "purchase_order_id": "of-o", "invoice_date": TODAY, "subtotal_amount": 100}
    bill |= {"tax_amount": 0, "total_amount": 100, **money}
    for n, (status, due) in enumerate((("received", 5), ("matched", 5), ("matched", 40))):
        add(VendorInvoice, id=f"of-b{n}", invoice_number=f"B{n}", status=status, due_date=TODAY + due * DAY, **bill)
    run = {"gross_total": 9, "deduction_total": 1, "net_total": 8, "staff_count": 1, "pay_date": TODAY, **place}
    for n, status in enumerate(("draft", "calculated", "approved")):
        by = {"approved_by_staff_profile_id": head, "approved_at": now} if status == "approved" else {}
        start = (TODAY.replace(day=1) - 40 * n * DAY).replace(day=1)
        add(PayRun, id=f"of-p{n}", period_start=start, period_end=start, status=status, **run, **by, **money)


def _people(conn: Connection, s: School, staff: dict[str, str], named: str) -> None:
    def add(model: Any, **values: Any) -> None:
        conn.execute(insert(model).values(tenant_id=s.tenant, **values))

    now = datetime.now(UTC)
    job = {"institution_id": s.id, "title": "Teacher", "department": "Teaching", "employment_type": "permanent"}
    add(Position, id="of-pos", code="T1", headcount=2, filled_count=1, status="open", **job)
    add(LeaveType, id="of-lt", code="SICK", name="Sick", paid=True, requires_document=False, sensitive=True,
        half_day_allowed=True, active=True)  # fmt: skip
    leave = {
        "leave_type_id": "of-lt",
        "from_": TODAY,
        "to": TODAY,
        "half_day": "none",
        "days": 1,
        "cover_needed": False,
    }
    for n, who in enumerate(("main", "north")):
        ends = TODAY + 10 * DAY if who == "main" else None
        add(StaffEmployment, id=f"of-e{n}", staff_profile_id=staff[who], employee_number=f"E{n}", end_date=ends,
            employment_type="permanent", start_date=TODAY - 90 * DAY, status="active")  # fmt: skip
        add(OnboardingTask, id=f"of-t{n}", staff_employment_id=f"of-e{n}", title="Sign", kind="document")
        add(StaffLeaveRequest, id=f"of-l{n}", staff_profile_id=staff[who], status="pending", **leave)
        yes = {"status": "approved", "decided_by_staff_profile_id": staff["all"], "decided_at": now}
        add(StaffLeaveRequest, id=f"of-y{n}", staff_profile_id=staff[who], **yes, **leave)
        add(StaffAttendanceDay, staff_profile_id=staff[who], date=TODAY, status="absent", worked_minutes=0,
            late_minutes=0)  # fmt: skip
    desk = {"category": "it", "audience": ["staff"], "sla_first_response_hours": 4, "sla_resolve_hours": 8}
    add(ServiceCatalogueItem, id="of-c", code="LAPTOP", name="Laptop", owner_role_code="admin", active=True, **desk)
    ticket = {"subject": SEALED, "body": SEALED, "priority": "normal", "sla_breached": False, "status": "open"}
    ticket |= {"attachment_file_ids": [], "created_at": now - 3 * DAY, "updated_at": now}
    late = {"catalogue_item_id": "of-c", "anonymous": False, "raised_by_person_id": named, "named_person_ids": []}
    add(ServiceRequest, id="of-s1", reference="SR-9001", client_id=uuid4(), kind="request", due_by=now - DAY,
        **late, **ticket)  # fmt: skip
    hidden = {"anonymous": True, "named_person_ids": [named]}
    add(ServiceRequest, id="of-s2", reference="SR-9002", client_id=uuid4(), kind="grievance", due_by=now + DAY,
        **hidden, **ticket)  # fmt: skip


def test_office_dashboards(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    provision(client, test_db, "k12")
    s = School(client, kc, "k12")
    s.enter("head")
    ids = set_up(s)
    address = {"line1": "2 North Road", "city": "Chennai", "countryCode": "IN"}
    campus = {"institutionId": s.id, "code": "NORTH", "name": "North", "timeZone": None, "address": address}
    north = s.post("campuses", campus)["id"]
    role: dict[str, Any] = {"allowedScopeKinds": ["institution", "campus"]}
    office = s.post("roles", {"name": "Office", "permissions": RIGHTS, **role})["id"]
    plain = s.post("roles", {"name": "Plain", "permissions": ["m63.ticket.read"], **role})["id"]
    reader(s, "all", "institution", s.id, office)
    reader(s, "main", "campus", ids["campus"], office)
    reader(s, "north", "campus", north, office)
    reader(s, "plain", "institution", s.id, plain)
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO entitlements (tenant_id, module_id, enabled, source) SELECT :t, m, true, 'plan' "
                "FROM unnest(CAST(:m AS text[])) m ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true"
            ),
            {"t": s.tenant, "m": [*MODULES]},
        )
        found = conn.execute(
            select(Person.legal_name, RoleProfile.id, RoleProfile.person_id)
            .join(RoleProfile, RoleProfile.person_id == Person.id)
            .where(RoleProfile.tenant_id == s.tenant)
        ).all()
        staff = {name: profile for name, profile, _ in found}
        for who, at in (("main", ids["campus"]), ("north", north)):
            conn.execute(text("UPDATE role_profiles SET campus_id = :c WHERE id = :p"), {"c": at, "p": staff[who]})
        _office(conn, s, ids["head"], staff["all"])
        _people(conn, s, staff, next(person for name, _, person in found if name == "main"))
    engine.dispose()

    s.enter("all")
    hr = {"staffActive": 2, "positionsOpen": 1, "joiningTasks": 2, "contractsEnding": 1}
    assert shown(client, "M47") == hr
    assert shown(client, "M48") == {"payRunsOpen": 2, "payRunsToPay": 1}
    assert shown(client, "M49") == {"leaveToDecide": 2, "staffOnLeave": 2, "staffAbsent": 2}
    assert shown(client, "M57") == {"stockLow": 2, "stockOut": 1, "assetsRepair": 1}
    bills = {"requestsToDecide": 1, "ordersWaiting": 1, "invoicesToCheck": 1, "invoicesToPay": 1}
    assert shown(client, "M58") == bills
    assert shown(client, "M63") == {"ticketsOpen": 2, "ticketsLate": 1, "ticketsNoOwner": 2}
    for who, ending in (
        ("main", 1),
        ("north", 0),
    ):  # staff of the own campus; rows of the whole institution are left out
        s.enter(who)
        hr = {"staffActive": 1, "positionsOpen": 0, "joiningTasks": 1, "contractsEnding": ending}
        assert shown(client, "M47") == hr, who
        assert shown(client, "M49") == {"leaveToDecide": 1, "staffOnLeave": 1, "staffAbsent": 1}, who
        assert shown(client, "M48") == shown(client, "M57") == shown(client, "M58") == {}, who
        tickets = 1 if who == "main" else 2  # "main" is named in the grievance
        assert shown(client, "M63") == {"ticketsOpen": tickets, "ticketsLate": 1, "ticketsNoOwner": tickets}, who
    s.enter("plain")
    assert not any(shown(client, module) for module in MODULES)
