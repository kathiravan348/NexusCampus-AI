"""PostgreSQL fixtures for M58 procurement reads."""

import secrets
from datetime import UTC, date, datetime
from typing import cast

from sqlalchemy import Connection, Table, create_engine, inspect, text

from nexus.modules.m57.models import InventoryStore
from nexus.modules.m58.models import (
    GoodsReceipt,
    ProcurementQuoteComparison,
    PurchaseOrder,
    PurchaseRequisition,
    PurchaseThreeWayMatch,
    Vendor,
    VendorInvoice,
    VendorQuote,
)
from tests.db.conftest import create_test_database, downgrade, drop_test_database, migrate

TABLES = tuple(
    cast(Table, model.__table__) for model in (Vendor, PurchaseRequisition, VendorQuote, ProcurementQuoteComparison)
)
VENDORS, REQUISITIONS, QUOTES, COMPARISONS = TABLES
ORDERS, RECEIPTS, INVOICES, MATCHES = ORDER_TABLES = tuple(
    cast(Table, model.__table__) for model in (PurchaseOrder, GoodsReceipt, VendorInvoice, PurchaseThreeWayMatch)
)
STORES = cast(Table, InventoryStore.__table__)
PRIYA = "rp-ls-priya-staff"
ARJUN = "rp-ls-arjun-staff"
HELEN = "rp-rv-helen-staff"
INSTANT = datetime(2026, 12, 10, 9, tzinfo=UTC)


def seed_order_write_rows(
    conn: Connection, stock_id: str, requisition_id: str, quotes: tuple[str, str], prices: list[dict[str, int | None]]
) -> None:
    conn.execute(
        text("""
            INSERT INTO stock_items
            (id, tenant_id, sku, name, unit, reorder_level, reorder_quantity, unit_cost, currency, active)
            VALUES (:id, 'ten-ls', 'NEX-473', 'Paper', 'each', 0, 0, 0, 'INR', true)
        """),
        {"id": stock_id},
    )
    conn.execute(
        REQUISITIONS.update()
        .where(REQUISITIONS.c.id == requisition_id)
        .values(status="approved", submitted_at=INSTANT, decided_at=INSTANT, decided_by_staff_profile_id=ARJUN)
    )
    conn.execute(
        QUOTES.insert(),
        [
            dict(
                id=quote_id,
                tenant_id="ten-ls",
                requisition_id=requisition_id,
                vendor_id="m58-ls-vendor-a",
                quote_ref=quote_id,
                currency="INR",
                valid_until=date(2099, 1, 1),
                received_at=INSTANT,
                total_amount=1530,
                lines=prices,
            )
            for quote_id in quotes
        ],
    )


def seed_procurement(conn: Connection, tenant: str, requester: str, other_staff: str) -> None:
    p = f"m58-{tenant}"
    scope = {"tenant_id": f"ten-{tenant}"}
    conn.execute(
        VENDORS.insert(),
        [
            dict(
                scope,
                id=f"{p}-vendor-a",
                name="Art Supplies",
                code="ART",
                status="active",
                contact_name="Sales Desk",
                contact_email="sales@example.test",
                phone="+911234567890",
                tax_id_last4="AB12",
                bank_account_last4="0042",
                einvoice_provider_key="demo_einvoice",
                external_ref="A1",
            ),
            dict(
                scope,
                id=f"{p}-vendor-b",
                name="Paper Supplies",
                code="PAPER",
                status="blocked",
                contact_name=None,
                contact_email=None,
                phone=None,
                tax_id_last4=None,
                bank_account_last4=None,
                einvoice_provider_key=None,
                external_ref=None,
            ),
        ],
    )
    requisition = dict(scope, institution_id=f"ins-{tenant}", purpose="Class materials", currency="INR")
    requisition_lines = [
        {"lineNo": 1, "stockItemId": None, "description": "Paper", "quantity": 2, "estimatedUnitCost": 500},
        {"lineNo": 2, "stockItemId": None, "description": "Pens", "quantity": 3, "estimatedUnitCost": 100},
    ]
    conn.execute(
        REQUISITIONS.insert(),
        [
            dict(
                requisition,
                id=f"{p}-req-a",
                number="REQ-001",
                requested_by_staff_profile_id=requester,
                status="submitted",
                submitted_at=INSTANT,
                lines=requisition_lines[::-1],
            ),
            dict(
                requisition,
                id=f"{p}-req-b",
                number="REQ-002",
                requested_by_staff_profile_id=other_staff,
                status="draft",
                submitted_at=None,
                lines=requisition_lines,
            ),
        ],
    )
    quote = dict(scope, currency="INR", valid_until=date(2026, 12, 30), received_at=INSTANT)
    quote_lines = [
        {"lineNo": 1, "unitPrice": 500, "leadTimeDays": 4},
        {"lineNo": 2, "unitPrice": 100, "leadTimeDays": None},
    ]
    conn.execute(
        QUOTES.insert(),
        [
            dict(
                quote,
                id=f"{p}-quote-a",
                requisition_id=f"{p}-req-a",
                vendor_id=f"{p}-vendor-a",
                quote_ref="Q-001",
                lines=quote_lines[::-1],
                total_amount=1300,
                file_id="opaque-quote-file",
            ),
            dict(
                quote,
                id=f"{p}-quote-b",
                requisition_id=f"{p}-req-a",
                vendor_id=f"{p}-vendor-b",
                quote_ref="Q-002",
                lines=quote_lines,
                total_amount=1300,
                file_id=None,
            ),
        ],
    )
    conn.execute(
        COMPARISONS.insert().values(
            **scope,
            id=f"{p}-comparison",
            requisition_id=f"{p}-req-a",
            ai_generated=True,
            recommended_quote_id=f"{p}-quote-a",
            ranked_quote_ids=[f"{p}-quote-a", f"{p}-quote-b"],
            reasons=["Earlier delivery"],
            decision="pending",
        )
    )


def verify_migration_round_trip() -> None:
    name = f"nexus_test_{secrets.token_hex(4)}"
    url, password = create_test_database(name)
    engine = create_engine(url)
    try:
        tables = {table.name for table in TABLES}
        migrate(url, password)
        downgrade(url, password, "0081_inventory_audits")
        assert tables.isdisjoint(inspect(engine).get_table_names())
        migrate(url, password)
        assert tables <= set(inspect(engine).get_table_names())
    finally:
        engine.dispose()
        drop_test_database(name)


def seed_orders(conn: Connection, tenant: str, staff: str) -> None:
    prefix = f"m58-{tenant}"
    scope = {"tenant_id": f"ten-{tenant}"}
    order = dict(
        scope,
        institution_id=f"ins-{tenant}",
        requisition_id=f"{prefix}-req-a",
        vendor_id=f"{prefix}-vendor-a",
        currency="INR",
        total_amount=1300,
        lines=[
            {"lineNo": 2, "description": "Pens", "stockItemId": None, "quantity": 3, "unitPrice": 100},
            {"lineNo": 1, "description": "Paper", "stockItemId": None, "quantity": 2, "unitPrice": 500},
        ],
    )
    conn.execute(
        ORDERS.insert(),
        [
            dict(
                order,
                id=f"{prefix}-order-b",
                number="PO-002",
                status="draft",
                issued_by_staff_profile_id=None,
                issued_at=None,
                vendor_quote_id=None,
            ),
            dict(
                order,
                id=f"{prefix}-order-a",
                number="PO-001",
                status="received",
                issued_by_staff_profile_id=staff,
                issued_at=INSTANT,
                vendor_quote_id=f"{prefix}-quote-a",
            ),
        ],
    )
    conn.execute(
        STORES.insert().values(
            **scope,
            id=f"{prefix}-store",
            institution_id=f"ins-{tenant}",
            code="M58-STORE",
            name="Main store",
            active=True,
        )
    )
    child = dict(scope, purchase_order_id=f"{prefix}-order-a")
    conn.execute(
        RECEIPTS.insert().values(
            **child,
            id=f"{prefix}-receipt",
            store_id=f"{prefix}-store",
            received_by_staff_profile_id=staff,
            received_at=INSTANT,
            created_at=INSTANT,
            delivery_note_file_id="opaque-delivery-note",
            lines=[
                {"lineNo": 2, "receivedQuantity": 4, "acceptedQuantity": 3, "rejectionNote": "One damaged pen"},
                {"lineNo": 1, "receivedQuantity": 2, "acceptedQuantity": 2, "rejectionNote": None},
            ],
        )
    )
    conn.execute(
        INVOICES.insert(),
        [
            dict(
                child,
                id=f"{prefix}-invoice-{suffix}",
                invoice_number=f"INV-{suffix.upper()}",
                vendor_id=f"{prefix}-vendor-a",
                currency="INR",
                invoice_date=INSTANT.date(),
                due_date=INSTANT.date(),
                subtotal_amount=1300,
                tax_amount=50,
                total_amount=1350,
                file_id="opaque-invoice-file",
                status="matched",
            )
            for suffix in ("b", "a")
        ],
    )
    conn.execute(
        MATCHES.insert(),
        [
            dict(
                child,
                vendor_invoice_id=f"{prefix}-invoice-{suffix}",
                currency="INR",
                ordered_amount=1300,
                received_amount=1300,
                invoiced_amount=1300,
                result="match",
                computed_at=INSTANT,
                lines=[
                    {"lineNo": 2, "orderedQuantity": 3, "acceptedQuantity": 3, "invoicedQuantity": 3},
                    {"lineNo": 1, "orderedQuantity": 2, "acceptedQuantity": 2, "invoicedQuantity": 2},
                ],
            )
            for suffix in ("b", "a")
        ],
    )
