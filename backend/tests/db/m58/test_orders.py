"""M58 order reads, tenant isolation, grants, constraints and migration reversal."""

import secrets
from collections.abc import Iterator
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, Table, create_engine, inspect, select, text
from sqlalchemy.exc import IntegrityError

from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.db.m58 import (
    ARJUN,
    HELEN,
    INSTANT,
    INVOICES,
    MATCHES,
    ORDER_TABLES,
    ORDERS,
    PRIYA,
    RECEIPTS,
    STORES,
    TABLES,
    seed_orders,
    seed_procurement,
)
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
ORDER_A = "m58-ls-order-a"
ORDER_B = "m58-ls-order-b"
FOREIGN_ORDER = "m58-rv-order-a"
ORDER_ROUTES = ("purchase-orders", f"purchase-orders/{ORDER_A}", "goods-receipts")
INVOICE_ROUTES = ("vendor-invoices", "purchase-three-way-matches")
ALL_ROUTES = (*ORDER_ROUTES, *INVOICE_ROUTES)
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
GUARDIAN = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}


@pytest.fixture
def orders(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    try:
        with engine.begin() as conn:
            for tenant, staff, manager in (("ls", ARJUN, PRIYA), ("rv", HELEN, HELEN)):
                seed_procurement(conn, tenant, staff, manager)
                seed_orders(conn, tenant, staff)
        yield engine
    finally:
        with engine.begin() as conn:
            conn.execute(MATCHES.delete().where(MATCHES.c.vendor_invoice_id.like("m58-%")))
            for table in (INVOICES, RECEIPTS, ORDERS, STORES, *reversed(TABLES)):
                conn.execute(table.delete().where(table.c.id.like("m58-%")))
        engine.dispose()


@pytest.mark.usefixtures("orders")
def test_order_routes(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    response = client.get(API + "purchase-orders", params={"page": 1, "pageSize": 1})
    assert response.status_code == 200
    page = response.json()
    assert (page["page"], page["pageSize"], page["total"]) == (1, 1, 2)
    [order] = page["items"]
    assert order["id"] == ORDER_A and order["tenantId"] == "ten-ls"
    assert order["totalAmount"] == 1300 and order["issuedAt"] == "2026-12-10T09:00:00Z"
    assert [line["lineNo"] for line in order["lines"]] == [1, 2]
    assert client.get(API + f"purchase-orders/{ORDER_A}").json() == order
    for order_id in ("missing", FOREIGN_ORDER):
        response = client.get(API + f"purchase-orders/{order_id}")
        assert response.status_code == 404 and response.json()["error"]["code"] == "not_found"

    for route, count in zip(("goods-receipts", *INVOICE_ROUTES), (1, 2, 2), strict=True):
        all_rows = client.get(API + route, params={"purchaseOrderId": " "})
        scoped = client.get(API + route, params={"purchaseOrderId": f" {ORDER_A} "})
        empty = client.get(API + route, params={"purchaseOrderId": ORDER_B})
        assert all_rows.status_code == scoped.status_code == empty.status_code == 200
        assert all_rows.json() == scoped.json()
        assert scoped.json()["total"] == count and empty.json()["total"] == 0
        assert all(row["purchaseOrderId"] == ORDER_A for row in scoped.json()["items"])
        for order_id in ("missing", FOREIGN_ORDER):
            response = client.get(API + route, params={"purchaseOrderId": order_id})
            assert response.status_code == 404 and response.json()["error"]["code"] == "not_found"

    [receipt] = client.get(API + "goods-receipts").json()["items"]
    assert receipt["deliveryNoteFileId"] == "opaque-delivery-note" and "updatedAt" not in receipt
    assert [line["lineNo"] for line in receipt["lines"]] == [1, 2]
    invoice, _ = client.get(API + "vendor-invoices").json()["items"]
    assert invoice["id"] == "m58-ls-invoice-a" and invoice["fileId"] == "opaque-invoice-file"
    assert invoice["invoiceDate"] == "2026-12-10" and invoice["totalAmount"] == 1350
    invoice_fields = (
        "id tenantId vendorId purchaseOrderId invoiceNumber invoiceDate dueDate currency "
        "subtotalAmount taxAmount totalAmount fileId status approvedByStaffProfileId "
        "approvedAt rejectionNote createdAt updatedAt"
    )
    assert set(invoice) == set(invoice_fields.split())
    matches = client.get(API + "purchase-three-way-matches").json()["items"]
    assert [row["vendorInvoiceId"] for row in matches] == ["m58-ls-invoice-a", "m58-ls-invoice-b"]
    assert set(matches[0]) == {
        "purchaseOrderId",
        "vendorInvoiceId",
        "currency",
        "orderedAmount",
        "receivedAmount",
        "invoicedAmount",
        "lines",
        "result",
        "computedAt",
    }
    assert [line["lineNo"] for line in matches[0]["lines"]] == [1, 2]
    assert matches[0]["result"] == "match" and matches[0]["computedAt"] == "2026-12-10T09:00:00Z"


def test_order_permissions(client: TestClient, kc: FakeKeycloak, orders: Engine) -> None:
    for viewer in (TEACHER, GUARDIAN):
        sign_in(client, kc, **viewer)
        for route in ALL_ROUTES:
            assert client.get(API + route).status_code == 403, route

    with orders.begin() as conn:
        conn.execute(
            text("""
            INSERT INTO role_permissions (role_id, permission_code, tenant_id)
            VALUES ('role-ls-teacher', 'm58.invoice.match', 'ten-ls')
            """)
        )
    try:
        sign_in(client, kc, **TEACHER)
        for route in ORDER_ROUTES:
            assert client.get(API + route).status_code == 403, route
        for route in INVOICE_ROUTES:
            response = client.get(API + route, params={"purchaseOrderId": ORDER_A})
            assert response.status_code == 200 and response.json()["total"] == 2
    finally:
        with orders.begin() as conn:
            conn.execute(
                text("""
                DELETE FROM role_permissions WHERE role_id = 'role-ls-teacher'
                  AND permission_code = 'm58.invoice.match' AND tenant_id = 'ten-ls'
                """)
            )

    sign_in(client, kc)
    switch = text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-ls' AND module_id = 'M58'")
    with orders.begin() as conn:
        conn.execute(switch, {"enabled": False})
    try:
        for route in ALL_ROUTES:
            response = client.get(API + route)
            assert response.status_code == 403 and response.json()["error"]["code"] == "module_disabled", route
    finally:
        with orders.begin() as conn:
            conn.execute(switch, {"enabled": True})


@pytest.mark.usefixtures("orders")
def test_order_rls_and_privileges(test_db: DbUrls) -> None:
    engine = create_engine(test_db.app_url)
    try:
        with engine.connect() as conn:
            for tenant in ("", "ten-ls", "ten-rv"):
                conn.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": tenant})
                for table in ORDER_TABLES:
                    assert conn.scalars(select(table.c.tenant_id).distinct()).all() == ([tenant] if tenant else [])
            for table in ORDER_TABLES:
                flags = conn.execute(
                    text(
                        "SELECT relrowsecurity, relforcerowsecurity, has_table_privilege(oid, 'SELECT'), "
                        "has_table_privilege(oid, 'INSERT'), has_table_privilege(oid, 'UPDATE'), "
                        "has_table_privilege(oid, 'DELETE') FROM pg_class WHERE oid = to_regclass(:name)"
                    ),
                    {"name": table.name},
                ).one()
                assert tuple(flags) == (True, True, True, True, table in (ORDERS, INVOICES), False)
    finally:
        engine.dispose()


def test_order_constraints(orders: Engine) -> None:
    early = datetime(2000, 1, 1, tzinfo=UTC)
    approved = {"status": "approved", "approved_at": INSTANT, "approved_by_staff_profile_id": PRIYA}
    invalid: tuple[tuple[Table, str, str, list[dict[str, object]]], ...] = (
        (
            ORDERS,
            "id",
            ORDER_A,
            [
                {"number": "PO-002"},
                {"number": "aa"},
                {"currency": "USD"},
                {"institution_id": "ins-rv"},
                {"total_amount": -1},
                {"total_amount": 1301},
                {"lines": [{"quantity": 1}]},
                {"issued_at": None},
                {"issued_by_staff_profile_id": None},
                {"status": "draft"},
                {"issued_at": None, "issued_by_staff_profile_id": None},
                {"issued_by_staff_profile_id": HELEN},
                {"cancel_reason": "Extra"},
                {"status": "cancelled"},
                {"status": "cancelled", "cancel_reason": " "},
                {"vendor_id": "m58-ls-vendor-b"},
                {"requisition_id": "m58-ls-req-b"},
                {"updated_at": early},
            ],
        ),
        (
            RECEIPTS,
            "id",
            "m58-ls-receipt",
            [
                {"purchase_order_id": FOREIGN_ORDER},
                {"store_id": "m58-rv-store"},
                {"received_by_staff_profile_id": HELEN},
                {"created_at": early},
                {"delivery_note_file_id": ""},
            ],
        ),
        (
            INVOICES,
            "id",
            "m58-ls-invoice-a",
            [
                {"purchase_order_id": FOREIGN_ORDER},
                {"vendor_id": "m58-ls-vendor-b"},
                {"currency": "USD"},
                {"invoice_number": " padded"},
                {"due_date": early.date()},
                {"total_amount": 1300},
                {"tax_amount": -1, "total_amount": 1299},
                {"file_id": ""},
                {"updated_at": early},
                {"approved_at": INSTANT},
                {"approved_by_staff_profile_id": PRIYA},
                {"status": "approved"},
                {**approved, "approved_at": None},
                {**approved, "approved_by_staff_profile_id": None},
                {**approved, "approved_by_staff_profile_id": HELEN},
                {"status": "rejected"},
                {"rejection_note": "Extra"},
                {"status": "rejected", "rejection_note": "  "},
            ],
        ),
        (
            MATCHES,
            "vendor_invoice_id",
            "m58-ls-invoice-a",
            [
                {"currency": "usd"},
                {"purchase_order_id": ORDER_B},
                {"purchase_order_id": FOREIGN_ORDER},
                {"vendor_invoice_id": "m58-ls-invoice-b"},
                {"received_amount": -1},
                {"invoiced_amount": 1200},
            ],
        ),
    )
    for table, key, row_id, updates in invalid:
        if "lines" in table.c:
            updates.extend([{"lines": {}}, {"lines": []}, {"lines": [{}] * 51}])
        for values in updates:
            with pytest.raises(IntegrityError), orders.begin() as conn:
                conn.execute(table.update().where(table.c[key] == row_id).values(values))

    with orders.begin() as conn:
        conn.execute(ORDERS.update().where(ORDERS.c.id == ORDER_A).values(status="cancelled", cancel_reason="Closed"))
        conn.execute(ORDERS.update().where(ORDERS.c.id == ORDER_B).values(status="cancelled", cancel_reason="Unused"))
        conn.execute(INVOICES.update().where(INVOICES.c.id == "m58-ls-invoice-a").values(**approved))
        conn.execute(
            MATCHES.update()
            .where(MATCHES.c.vendor_invoice_id == "m58-ls-invoice-a")
            .values(invoiced_amount=1200, result="price_mismatch")
        )


def test_order_migration_round_trip(postgres: None) -> None:
    name = f"nexus_test_{secrets.token_hex(4)}"
    url, password = create_test_database(name)
    engine = create_engine(url)
    try:
        tables = {table.name for table in ORDER_TABLES}
        migrate(url, password)
        downgrade(url, password, "0082_procurement")
        db = inspect(engine)
        assert tables.isdisjoint(db.get_table_names())
        assert "uq_vendor_quotes_ref_vendor" not in {
            item["name"] for item in db.get_unique_constraints("vendor_quotes")
        }
        migrate(url, password)
        assert tables <= set(inspect(engine).get_table_names())
    finally:
        engine.dispose()
        drop_test_database(name)
