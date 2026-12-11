"""Exercise the five M58 order writes as nexus_app on PostgreSQL."""

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, select, text

from nexus.modules.m58.models import SAFE_INT
from tests.db.auth_fixtures import sign_in
from tests.db.m58 import (
    ARJUN,
    COMPARISONS,
    INSTANT,
    INVOICES,
    MATCHES,
    ORDERS,
    PRIYA,
    QUOTES,
    RECEIPTS,
    STORES,
    seed_order_write_rows,
)
from tests.db.m58.test_orders import API, FOREIGN_ORDER, ORDER_A, ORDER_B, TEACHER
from tests.db.m58.test_orders import orders as orders
from tests.db.m58.test_requisition_writes import post, request
from tests.fake_keycloak import FakeKeycloak

PO, GR, VI = "purchase-orders", "goods-receipts", "vendor-invoices"
REQ = "m58-ls-req-b"
QUOTE = "m58-ls-quote-c"
ALTERNATIVE = "m58-ls-quote-d"
STORE = "m58-ls-store"
STOCK = "m58-ls-stock-473"
COMPARISON = "m58-ls-order-comparison"
RAISE = {"requisitionId": REQ, "vendorQuoteId": QUOTE}
ISSUE = {"status": "issued"}
CANCEL = {"status": "cancelled", "cancelReason": "  Superseded  "}
APPROVE = {"decision": "approved"}
REJECT = {"decision": "rejected", "rejectionNote": "Wrong amount"}
PRICE_LINES: list[dict[str, int | None]] = [
    {"lineNo": 1, "unitPrice": 600, "leadTimeDays": None},
    {"lineNo": 2, "unitPrice": 110, "leadTimeDays": 1},
]
ORDER_LINES = [
    {"lineNo": 1, "description": "Paper", "stockItemId": STOCK, "quantity": 2, "unitPrice": 500},
    {"lineNo": 2, "description": "Pens", "stockItemId": None, "quantity": 3, "unitPrice": 100},
]
INVOICE = {
    "purchaseOrderId": ORDER_B,
    "invoiceNumber": "INV-473",
    "invoiceDate": "2026-12-10",
    "dueDate": "2026-12-11",
    "taxAmount": 100,
    "lines": [{"lineNo": 1, "quantity": 2, "unitPrice": 500}, {"lineNo": 2, "quantity": 3, "unitPrice": 100}],
}


@pytest.fixture
def records(orders: Engine) -> Iterator[Engine]:
    with orders.begin() as conn:
        seed_order_write_rows(conn, STOCK, REQ, (QUOTE, ALTERNATIVE), PRICE_LINES)
        conn.execute(ORDERS.update().where(ORDERS.c.id == ORDER_A).values(number="PO-LS-001"))
        conn.execute(ORDERS.update().where(ORDERS.c.id == ORDER_B).values(lines=ORDER_LINES, number="PO-LS-003"))
    try:
        yield orders
    finally:
        with orders.begin() as conn:
            conn.execute(MATCHES.delete().where(MATCHES.c.purchase_order_id.in_([ORDER_A, ORDER_B])))
            conn.execute(INVOICES.delete().where(INVOICES.c.purchase_order_id.in_([ORDER_A, ORDER_B])))
            conn.execute(RECEIPTS.delete().where(RECEIPTS.c.purchase_order_id == ORDER_B))
            conn.execute(ORDERS.delete().where(ORDERS.c.requisition_id == REQ))
            conn.execute(text("DELETE FROM stock_levels WHERE stock_item_id = :id"), {"id": STOCK})
            conn.execute(text("DELETE FROM stock_movements WHERE stock_item_id = :id"), {"id": STOCK})
            conn.execute(text("DELETE FROM stock_items WHERE id = :id"), {"id": STOCK})


def receipt(*quantities: tuple[int, int]) -> dict[str, object]:
    return {
        "purchaseOrderId": ORDER_B,
        "storeId": STORE,
        "receivedAt": "2026-12-10T09:00Z",
        "lines": [
            {"lineNo": number, "receivedQuantity": quantity, "acceptedQuantity": quantity, "rejectionNote": None}
            for number, quantity in quantities
        ],
    }


def test_raise_guards_and_replay(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc)
    assert request(client, PO, RAISE).status_code == 400
    post(client, PO, {**RAISE, "requisitionId": "m58-rv-req-a"}, 422, field="requisitionId")
    for quote_id in ("m58-rv-quote-a", "m58-ls-quote-a"):
        post(client, PO, {**RAISE, "vendorQuoteId": quote_id}, 422, field="vendorQuoteId")
    for changed, status, field in (
        ({"valid_until": date(2000, 1, 1)}, 409, None),
        ({"vendor_id": "m58-ls-vendor-b"}, 409, None),
        ({"lines": PRICE_LINES[:1]}, 422, "vendorQuoteId"),
        ({"lines": [{**PRICE_LINES[0], "unitPrice": SAFE_INT}, PRICE_LINES[1]]}, 422, "vendorQuoteId"),
    ):
        with records.begin() as conn:
            conn.execute(QUOTES.update().where(QUOTES.c.id == QUOTE).values(**changed))
        post(client, PO, RAISE, status, field=field)
        with records.begin() as conn:
            conn.execute(
                QUOTES.update()
                .where(QUOTES.c.id == QUOTE)
                .values(
                    valid_until=date(2099, 1, 1),
                    vendor_id="m58-ls-vendor-a",
                    lines=PRICE_LINES,
                )
            )
    with records.begin() as conn:
        conn.execute(
            COMPARISONS.insert().values(
                id=COMPARISON,
                tenant_id="ten-ls",
                requisition_id=REQ,
                ai_generated=True,
                decision="pending",
                recommended_quote_id=ALTERNATIVE,
                ranked_quote_ids=[ALTERNATIVE, QUOTE],
                reasons=["Earlier delivery"],
                created_at=INSTANT,
            )
        )
    post(client, PO, RAISE, 409)
    with records.begin() as conn:
        comparison = COMPARISONS.update().where(COMPARISONS.c.id == COMPARISON)
        conn.execute(comparison.values(decision="accepted", decided_at=INSTANT, decided_by_staff_profile_id=PRIYA))
    post(client, PO, RAISE, 409)
    with records.begin() as conn:
        conn.execute(comparison.values(decision="overridden", chosen_quote_id=QUOTE))
    key = str(uuid4())
    order = post(client, PO, RAISE, 201, key=key).json()
    assert order["status"] == "draft" and order["totalAmount"] == 1530 and order["number"] == "PO-LS-002"
    assert [line["unitPrice"] for line in order["lines"]] == [600, 110]
    replay = post(client, PO, RAISE, 201, key=key)
    assert replay.headers["Idempotent-Replay"] == "true" and replay.json() == order
    post(client, PO, {**RAISE, "vendorQuoteId": "missing"}, 409, key=key)
    path = f"{PO}/{order['id']}/status"
    post(client, path, {"status": "cancelled"}, 422, field="cancelReason")
    assert post(client, path, CANCEL, 200).json()["cancelReason"] == "Superseded"
    post(client, path, ISSUE, 409)
    post(client, PO, RAISE, 201)


@pytest.mark.usefixtures("records")
def test_concurrent_raises(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    barrier = Barrier(2)

    def attempt(_: int) -> int:
        barrier.wait(timeout=10)
        return request(client, PO, RAISE, str(uuid4())).status_code

    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(attempt, range(2))) == [201, 409]


def test_receipts_and_inventory_are_atomic(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc)
    path = f"{PO}/{ORDER_B}/status"
    post(client, f"{PO}/{FOREIGN_ORDER}/status", {}, 404)
    partial = receipt((1, 1))
    post(client, GR, partial, 409)
    issued = post(client, path, ISSUE, 200).json()
    assert issued["issuedByStaffProfileId"] == PRIYA and issued["issuedAt"] == issued["updatedAt"]
    post(client, path, ISSUE, 409)
    post(client, GR, {**partial, "purchaseOrderId": FOREIGN_ORDER}, 422, field="purchaseOrderId")
    post(client, GR, {**partial, "storeId": "m58-rv-store"}, 422, field="storeId")
    with records.begin() as conn:
        conn.execute(STORES.update().where(STORES.c.id == STORE).values(active=False))
    post(client, GR, partial, 422, field="storeId")
    with records.begin() as conn:
        conn.execute(STORES.update().where(STORES.c.id == STORE).values(active=True))
        conn.execute(
            ORDERS.update()
            .where(ORDERS.c.id == ORDER_B)
            .values(
                lines=[{**ORDER_LINES[0], "stockItemId": "unavailable"}, ORDER_LINES[1]],
            )
        )
    post(client, GR, partial, 409)
    with records.begin() as conn:
        conn.execute(ORDERS.update().where(ORDERS.c.id == ORDER_B).values(lines=ORDER_LINES))
    for instant in ("2026-12-10T09:00:00+00:00", "2099-01-01T00:00Z"):
        post(client, GR, {**partial, "receivedAt": instant}, 422, field="receivedAt")
    post(client, GR, receipt((3, 1)), 422, field="lines.0.lineNo")
    key = str(uuid4())
    first = post(client, GR, partial, 201, key=key).json()
    assert post(client, GR, partial, 201, key=key).json() == first
    assert client.get(API + f"{PO}/{ORDER_B}").json()["status"] == "partially_received"
    post(client, path, CANCEL, 409)
    post(client, GR, receipt((1, 2), (2, 3)), 409)
    post(client, GR, receipt((1, 1), (2, 3)), 201)
    assert client.get(API + f"{PO}/{ORDER_B}").json()["status"] == "received"
    with records.connect() as conn:
        moves = conn.execute(
            text(
                "SELECT kind, quantity, reason, occurred_at, client_id FROM stock_movements WHERE stock_item_id = :id"
            ),
            {"id": STOCK},
        ).all()
        assert len(moves) == 2 and len({row.client_id for row in moves}) == 2
        assert all(row[:4] == ("receipt", 1, "PO-LS-003", INSTANT) for row in moves)
        assert conn.scalar(text("SELECT on_hand FROM stock_levels WHERE stock_item_id = :id"), {"id": STOCK}) == 2
        assert len(conn.execute(select(RECEIPTS.c.id).where(RECEIPTS.c.purchase_order_id == ORDER_B)).all()) == 2
        [audit] = conn.execute(
            text("SELECT changes FROM audit_events WHERE target_id = :id"), {"id": first["id"]}
        ).all()
        assert all(set(change) == {"field", "sensitive"} for change in audit.changes)


def test_invoice_match_snapshot_and_invoice_only_permissions(
    client: TestClient, kc: FakeKeycloak, records: Engine
) -> None:
    sign_in(client, kc)
    post(client, VI, INVOICE, 409)
    post(client, f"{PO}/{ORDER_B}/status", ISSUE, 200)
    post(client, VI, {**INVOICE, "purchaseOrderId": FOREIGN_ORDER}, 422, field="purchaseOrderId")
    post(client, VI, {**INVOICE, "dueDate": "2026-12-09"}, 422, field="dueDate")
    post(client, VI, {**INVOICE, "lines": [{"lineNo": 1, "quantity": 1, "unitPrice": 1}]}, 422, field="lines")
    post(client, VI, {**INVOICE, "taxAmount": SAFE_INT}, 422, field="taxAmount")
    early = post(client, VI, INVOICE, 201).json()
    post(client, GR, receipt((1, 2), (2, 3)), 201)
    with records.begin() as conn:
        conn.execute(
            text("""
            INSERT INTO role_permissions (role_id, permission_code, tenant_id)
            VALUES ('role-ls-teacher', 'm58.invoice.match', 'ten-ls')
        """)
        )
        conn.execute(MATCHES.delete().where(MATCHES.c.vendor_invoice_id == "m58-ls-invoice-a"))
    try:
        sign_in(client, kc, **TEACHER)
        for path, body in ((PO, RAISE), (GR, receipt((1, 1))), (f"{PO}/{ORDER_B}/status", CANCEL)):
            post(client, path, body, 403)
        assert request(client, VI, INVOICE).status_code == 400
        post(client, f"{VI}/m58-rv-invoice-a/decision", {}, 404)
        post(client, f"{VI}/m58-ls-invoice-a/decision", APPROVE, 409)
        post(client, VI, {**INVOICE, "purchaseOrderId": ORDER_A}, 409)
        lines = [{"lineNo": 1, "quantity": 2, "unitPrice": 501}, {"lineNo": 2, "quantity": 3, "unitPrice": 100}]
        price = post(client, VI, {**INVOICE, "invoiceNumber": "INV-PRICE", "lines": lines}, 201).json()
        matched = post(client, VI, {**INVOICE, "invoiceNumber": "INV-MATCH"}, 201).json()
        assert (matched["status"], matched["subtotalAmount"], matched["totalAmount"]) == ("matched", 1300, 1400)
        assert early["status"] == price["status"] == "mismatch"
        snapshots = client.get(API + "purchase-three-way-matches", params={"purchaseOrderId": ORDER_B}).json()["items"]
        by_id = {row["vendorInvoiceId"]: row for row in snapshots}
        assert by_id[early["id"]]["result"] == "quantity_mismatch" and by_id[early["id"]]["receivedAmount"] == 0
        assert by_id[price["id"]]["result"] == "price_mismatch" and by_id[price["id"]]["invoicedAmount"] == 1302
        assert by_id[matched["id"]]["result"] == "match" and by_id[matched["id"]]["receivedAmount"] == 1300
        post(client, f"{VI}/{early['id']}/decision", APPROVE, 409)
        post(client, f"{VI}/{price['id']}/decision", {"decision": "rejected"}, 422, field="rejectionNote")
        assert post(client, f"{VI}/{price['id']}/decision", REJECT, 200).json()["status"] == "rejected"
        approved = post(client, f"{VI}/{matched['id']}/decision", APPROVE, 200).json()
        assert approved["status"] == "approved" and approved["approvedByStaffProfileId"] == ARJUN
    finally:
        with records.begin() as conn:
            conn.execute(
                text(
                    "DELETE FROM role_permissions "
                    "WHERE role_id = 'role-ls-teacher' AND permission_code = 'm58.invoice.match'"
                )
            )


def test_disabled_or_inactive_writes_are_denied_before_the_key(
    client: TestClient, kc: FakeKeycloak, records: Engine
) -> None:
    sign_in(client, kc)
    disable = "UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-ls' AND module_id = 'M58'"
    staff = "UPDATE role_profiles SET status = :status WHERE id = :id"
    try:
        with records.begin() as conn:
            conn.execute(text(disable), {"enabled": False})
        for route in (PO, VI):
            assert request(client, route, {}).status_code == 403
        with records.begin() as conn:
            conn.execute(text(disable), {"enabled": True})
            conn.execute(text(staff), {"status": "inactive", "id": PRIYA})
        for route in (PO, VI):
            assert request(client, route, {}).status_code == 403
    finally:
        with records.begin() as conn:
            conn.execute(text(disable), {"enabled": True})
            conn.execute(text(staff), {"status": "active", "id": PRIYA})
