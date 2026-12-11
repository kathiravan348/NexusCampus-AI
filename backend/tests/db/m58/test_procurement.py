"""M58 read routes, tenancy, grants, constraints and migration reversal."""

from collections.abc import Iterator
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, Table, create_engine, select, text
from sqlalchemy.exc import IntegrityError

from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m58 import (
    ARJUN,
    COMPARISONS,
    HELEN,
    INSTANT,
    PRIYA,
    QUOTES,
    REQUISITIONS,
    TABLES,
    VENDORS,
    seed_procurement,
    verify_migration_round_trip,
)
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
GUARDIAN = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}
READ_ROUTES = ("vendors", "purchase-requisitions", "purchase-requisitions/m58-ls-req-a")
MANAGE_ROUTES = ("vendor-quotes", "procurement-quote-comparisons")


@pytest.fixture
def procurement(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    try:
        with engine.begin() as conn:
            seed_procurement(conn, "ls", ARJUN, PRIYA)
            seed_procurement(conn, "rv", HELEN, HELEN)
        yield engine
    finally:
        with engine.begin() as conn:
            for table in reversed(TABLES):
                conn.execute(table.delete().where(table.c.id.like("m58-%")))
        engine.dispose()


@pytest.mark.usefixtures("procurement")
def test_manager_reads(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    response = client.get(API + "vendors", params={"page": 1, "pageSize": 1})
    assert response.status_code == 200
    page = response.json()
    assert (page["page"], page["pageSize"], page["total"]) == (1, 1, 2)
    vendor = page["items"][0]
    assert vendor["id"] == "m58-ls-vendor-a" and vendor["tenantId"] == "ten-ls"
    assert vendor["taxIdLast4"] == "AB12" and vendor["bankAccountLast4"] == "0042"
    assert vendor["einvoiceProviderKey"] == "demo_einvoice"
    assert set(vendor) == {
        "id",
        "tenantId",
        "name",
        "code",
        "contactName",
        "contactEmail",
        "phone",
        "taxIdLast4",
        "bankAccountLast4",
        "einvoiceProviderKey",
        "externalRef",
        "status",
        "createdAt",
        "updatedAt",
    }
    response = client.get(API + "purchase-requisitions")
    assert response.status_code == 200
    requisitions = response.json()["items"]
    assert [row["id"] for row in requisitions] == ["m58-ls-req-a", "m58-ls-req-b"]
    response = client.get(API + "purchase-requisitions/m58-ls-req-a")
    assert response.status_code == 200 and response.json() == requisitions[0]
    assert response.json()["lines"][0] == {
        "lineNo": 1,
        "stockItemId": None,
        "description": "Paper",
        "quantity": 2,
        "estimatedUnitCost": 500,
    }
    assert [line["lineNo"] for line in response.json()["lines"]] == [1, 2]
    assert response.json()["submittedAt"] == "2026-12-10T09:00:00Z"

    for route, count in zip(MANAGE_ROUTES, (2, 1), strict=True):
        all_rows = client.get(API + route, params={"requisitionId": " "})
        scoped = client.get(API + route, params={"requisitionId": " m58-ls-req-a "})
        empty = client.get(API + route, params={"requisitionId": "m58-ls-req-b"})
        assert all_rows.status_code == scoped.status_code == empty.status_code == 200
        assert all_rows.json() == scoped.json()
        assert scoped.json()["total"] == count and empty.json()["total"] == 0
        assert all(row["tenantId"] == "ten-ls" for row in scoped.json()["items"])
        for requisition_id in ("missing", "m58-rv-req-a"):
            response = client.get(API + route, params={"requisitionId": requisition_id})
            assert response.status_code == 404 and response.json()["error"]["code"] == "not_found"

    quotes = client.get(API + "vendor-quotes").json()["items"]
    assert [quote["id"] for quote in quotes] == ["m58-ls-quote-a", "m58-ls-quote-b"]
    assert quotes[0]["lines"] == [
        {"lineNo": 1, "unitPrice": 500, "leadTimeDays": 4},
        {"lineNo": 2, "unitPrice": 100, "leadTimeDays": None},
    ]
    assert quotes[0]["totalAmount"] == 1300 and quotes[0]["validUntil"] == "2026-12-30"
    assert quotes[0]["fileId"] == "opaque-quote-file"
    assert set(quotes[0]) == {
        "id",
        "tenantId",
        "requisitionId",
        "vendorId",
        "quoteRef",
        "currency",
        "validUntil",
        "lines",
        "totalAmount",
        "fileId",
        "receivedAt",
        "createdAt",
        "updatedAt",
    }
    [comparison] = client.get(API + "procurement-quote-comparisons").json()["items"]
    assert comparison["aiGenerated"] is True and comparison["decision"] == "pending"
    assert comparison["recommendedQuoteId"] == "m58-ls-quote-a"
    assert comparison["rankedQuoteIds"] == ["m58-ls-quote-a", "m58-ls-quote-b"]
    assert comparison["chosenQuoteId"] is None and "updatedAt" not in comparison
    for req_id in ("missing", "m58-rv-req-a"):
        assert client.get(API + f"purchase-requisitions/{req_id}").status_code == 404


def test_read_scope_and_entitlement(client: TestClient, kc: FakeKeycloak, procurement: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    assert client.get(API + "vendors").status_code == 200
    response = client.get(API + "purchase-requisitions")
    assert response.status_code == 200 and response.json()["total"] == 1
    assert [row["id"] for row in response.json()["items"]] == ["m58-ls-req-a"]
    assert client.get(API + "purchase-requisitions/m58-ls-req-a").status_code == 200
    assert client.get(API + "purchase-requisitions/m58-ls-req-b").status_code == 404
    for route in MANAGE_ROUTES:
        assert client.get(API + route).status_code == 403
    sign_in(client, kc, **GUARDIAN)
    for route in (*READ_ROUTES, *MANAGE_ROUTES):
        assert client.get(API + route).status_code == 403, route
    sign_in(client, kc)
    switch = text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-ls' AND module_id = 'M58'")
    with procurement.begin() as conn:
        enabled = conn.scalar(text("SELECT enabled FROM entitlements WHERE tenant_id = 'ten-ls' AND module_id = 'M58'"))
        conn.execute(switch, {"enabled": False})
    try:
        for route in (*READ_ROUTES, *MANAGE_ROUTES):
            response = client.get(API + route)
            assert response.status_code == 403 and response.json()["error"]["code"] == "module_disabled", route
    finally:
        with procurement.begin() as conn:
            conn.execute(switch, {"enabled": enabled})


@pytest.mark.usefixtures("procurement")
def test_forced_rls_and_grants(test_db: DbUrls) -> None:
    engine = create_engine(test_db.app_url)
    try:
        with engine.connect() as conn:
            for tenant in ("", "ten-ls", "ten-rv"):
                conn.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": tenant})
                for table in TABLES:
                    assert conn.scalars(select(table.c.tenant_id).distinct()).all() == ([tenant] if tenant else [])
            for table in TABLES:
                flags = conn.execute(
                    text(
                        "SELECT relrowsecurity, relforcerowsecurity, has_table_privilege(oid, 'SELECT'), "
                        "has_table_privilege(oid, 'INSERT'), has_table_privilege(oid, 'UPDATE'), "
                        "has_table_privilege(oid, 'DELETE') FROM pg_class WHERE oid = to_regclass(:name)"
                    ),
                    {"name": table.name},
                ).one()
                assert tuple(flags) == (
                    True,
                    True,
                    True,
                    table in (REQUISITIONS, QUOTES),
                    table in (REQUISITIONS, COMPARISONS),
                    False,
                )
    finally:
        engine.dispose()


def test_procurement_constraints(procurement: Engine) -> None:
    early = datetime(2000, 1, 1, tzinfo=UTC)
    approved = {"status": "approved", "decided_at": INSTANT, "decided_by_staff_profile_id": PRIYA}
    override = {
        "decision": "overridden",
        "decided_at": datetime(2099, 1, 1, tzinfo=UTC),
        "decided_by_staff_profile_id": PRIYA,
        "chosen_quote_id": "m58-ls-quote-b",
    }
    invalid: tuple[tuple[Table, str, list[dict[str, object]]], ...] = (
        (
            VENDORS,
            "vendor-a",
            [
                {"code": "PAPER"},
                {"code": "lower"},
                {"contact_email": "sales@"},
                {"tax_id_last4": "ab12"},
                {"bank_account_last4": "AB12"},
                {"einvoice_provider_key": "bad-key"},
                {"external_ref": " "},
                {"updated_at": early},
            ],
        ),
        (
            REQUISITIONS,
            "req-a",
            [
                {"number": "REQ-002"},
                {"number": "A1"},
                {"institution_id": "ins-rv"},
                {"requested_by_staff_profile_id": HELEN},
                {"status": "draft"},
                {"submitted_at": None},
                {"decided_at": INSTANT},
                {"decided_by_staff_profile_id": PRIYA},
                {**approved, "decided_at": None},
                {**approved, "decided_by_staff_profile_id": None},
                {**approved, "decided_by_staff_profile_id": ARJUN},
                {**approved, "decided_at": early},
                {**approved, "decided_by_staff_profile_id": HELEN},
                {**approved, "status": "rejected"},
                {"decision_note": " "},
                {"purpose": " untrimmed"},
                {"lines": []},
                {"lines": [{}] * 51},
                {"lines": {}},
            ],
        ),
        (
            QUOTES,
            "quote-a",
            [
                {"requisition_id": "m58-rv-req-a"},
                {"vendor_id": "m58-rv-vendor-a"},
                {"currency": "USD"},
                {"total_amount": -1},
                {"total_amount": 9_007_199_254_740_992},
                {"quote_ref": ""},
                {"file_id": ""},
                {"lines": []},
                {"lines": [{}] * 51},
            ],
        ),
        (
            COMPARISONS,
            "comparison",
            [
                {"requisition_id": "m58-rv-req-a"},
                {"requisition_id": "m58-ls-req-b"},
                {"ai_generated": False},
                {"ranked_quote_ids": ["m58-ls-quote-a"]},
                {"ranked_quote_ids": ["m58-ls-quote-a"] * 2},
                {"ranked_quote_ids": ["m58-ls-quote-a", *map(str, range(10))]},
                {"ranked_quote_ids": ["m58-ls-quote-a", None]},
                {"recommended_quote_id": "m58-ls-quote-b"},
                {"reasons": []},
                {"reasons": ["Reason"] * 6},
                {"reasons": [" "]},
                {"reasons": [None]},
                {"decided_at": override["decided_at"]},
                {"decided_by_staff_profile_id": PRIYA},
                {"decision": "accepted"},
                {"chosen_quote_id": "m58-ls-quote-b"},
                {**override, "decided_at": None},
                {**override, "decided_by_staff_profile_id": None},
                {**override, "decided_at": early},
                {**override, "chosen_quote_id": None},
                {**override, "chosen_quote_id": "m58-ls-quote-a"},
                {**override, "chosen_quote_id": "m58-rv-quote-b"},
            ],
        ),
    )
    for table, suffix, updates in invalid:
        for values in updates:
            with pytest.raises(IntegrityError), procurement.begin() as conn:
                conn.execute(table.update().where(table.c.id == f"m58-ls-{suffix}").values(values))
    with procurement.begin() as conn:
        conn.execute(REQUISITIONS.update().where(REQUISITIONS.c.id == "m58-ls-req-a").values(**approved))
        conn.execute(COMPARISONS.update().where(COMPARISONS.c.id == "m58-ls-comparison").values(**override))


def test_procurement_downgrade_and_upgrade(postgres: None) -> None:
    verify_migration_round_trip()
