"""PostgreSQL fixtures for M58 procurement reads."""

import secrets
from datetime import UTC, date, datetime
from typing import cast

from sqlalchemy import Connection, Table, create_engine, inspect

from nexus.modules.m58.models import ProcurementQuoteComparison, PurchaseRequisition, Vendor, VendorQuote
from tests.db.conftest import create_test_database, downgrade, drop_test_database, migrate

TABLES = tuple(
    cast(Table, model.__table__) for model in (Vendor, PurchaseRequisition, VendorQuote, ProcurementQuoteComparison)
)
VENDORS, REQUISITIONS, QUOTES, COMPARISONS = TABLES
PRIYA = "rp-ls-priya-staff"
ARJUN = "rp-ls-arjun-staff"
HELEN = "rp-rv-helen-staff"
INSTANT = datetime(2026, 12, 10, 9, tzinfo=UTC)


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
