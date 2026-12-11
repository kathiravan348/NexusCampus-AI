"""M57 count, audit and reorder API parity and database invariants."""

import secrets
from collections.abc import Iterator
from datetime import date, timedelta
from typing import cast
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, Table, create_engine, inspect, select, text
from sqlalchemy.exc import IntegrityError

from nexus.core.schemas import Contract
from nexus.modules.m57.audit_models import (
    AssetAudit,
    AssetAuditLine,
    StockCount,
    StockCountLine,
    StockReorderSuggestion,
)
from nexus.modules.m57.audit_schemas import (
    AssetAuditLineOut,
    AssetAuditOut,
    StockCountLineOut,
    StockCountOut,
    StockReorderSuggestionOut,
)
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.db.m57 import CLIENT_ID, HELEN, INSTANT, PRIYA, seed_inventory
from tests.db.m57 import TABLES as INVENTORY_TABLES
from tests.db.m57.test_inventory import GUARDIAN, TEACHER
from tests.fake_keycloak import FakeKeycloak

TABLES = tuple(
    cast(Table, model.__table__)
    for model in (StockCount, StockCountLine, AssetAudit, AssetAuditLine, StockReorderSuggestion)
)
COUNTS, COUNT_LINES, AUDITS, AUDIT_LINES, SUGGESTIONS = TABLES
API = "/api/v1/"
ROUTES = ("stock-counts", "stock-count-lines", "asset-audits", "asset-audit-lines", "stock-reorder-suggestions")
SCHEMAS: tuple[type[Contract], ...] = (
    StockCountOut,
    StockCountLineOut,
    AssetAuditOut,
    AssetAuditLineOut,
    StockReorderSuggestionOut,
)
DAY = date(2026, 12, 10)
EARLIER = INSTANT - timedelta(hours=1)
LATER = INSTANT + timedelta(hours=1)


def _seed_audits(conn: Connection, tenant: str, staff: str) -> None:
    prefix = f"m57-{tenant}"
    scope = {"tenant_id": f"ten-{tenant}"}
    timed = {**scope, "created_at": INSTANT, "updated_at": INSTANT}
    count = {**timed, "scheduled_on": DAY}
    audit = {**timed, "institution_id": f"ins-{tenant}", "status": "open", "started_on": DAY}
    # fmt: off
    conn.execute(COUNTS.insert(), [
        {**count, "id": f"{prefix}-count", "store_id": f"{prefix}-store", "status": "counting", "started_at": INSTANT},
        {**count, "id": f"{prefix}-empty", "store_id": f"{prefix}-annex", "status": "planned", "started_at": None},
    ])
    conn.execute(COUNT_LINES.insert().values(
        **scope, id=f"{prefix}-count-line", stock_count_id=f"{prefix}-count", stock_item_id=f"{prefix}-item",
        client_id=CLIENT_ID, expected_quantity=7, counted_quantity=6, variance=-1, note="One short",
        counted_by_staff_profile_id=staff, counted_at=INSTANT, created_at=INSTANT,
    ))
    conn.execute(AUDITS.insert(), [{**audit, "id": f"{prefix}-audit"}, {**audit, "id": f"{prefix}-empty"}])
    conn.execute(AUDIT_LINES.insert().values(
        **scope, id=f"{prefix}-audit-line", asset_audit_id=f"{prefix}-audit", asset_id=f"{prefix}-mid",
        result="moved", found_location_text="Annex", photo_file_id="file-audit-photo", checked_at=INSTANT,
        checked_by_staff_profile_id=staff,
    ))
    conn.execute(SUGGESTIONS.insert().values(
        **scope, id=f"{prefix}-suggestion", store_id=f"{prefix}-store", stock_item_id=f"{prefix}-item",
        suggested_quantity=20, reasons=["Below reorder level"], created_at=INSTANT, decision="pending",
    ))
    # fmt: on


@pytest.fixture
def audit_db(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    try:
        with engine.begin() as conn:
            for tenant, staff in (("ls", PRIYA), ("rv", HELEN)):
                seed_inventory(conn, tenant, staff)
                _seed_audits(conn, tenant, staff)
        yield engine
    finally:
        with engine.begin() as conn:
            for table in reversed((*INVENTORY_TABLES, *TABLES)):
                column = table.c.store_id if table.name == "stock_levels" else table.c.id
                conn.execute(table.delete().where(column.like("m57-%")))
        engine.dispose()


@pytest.mark.usefixtures("audit_db")
def test_audit_routes(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    results = {}
    for route, schema in zip(ROUTES, SCHEMAS, strict=True):
        response = client.get(API + route)
        assert response.status_code == 200, route
        page = response.json()
        items = page["items"]
        assert page["total"] == len(items) == (2 if route in ("stock-counts", "asset-audits") else 1)
        for row in items:
            assert schema.model_validate(row).model_dump(by_alias=True, mode="json") == row
            assert row["tenantId"] == "ten-ls"
        results[route] = items
    assert results["stock-count-lines"][0]["clientId"] == str(CLIENT_ID)
    assert results["asset-audit-lines"][0]["photoFileId"] == "file-audit-photo"
    assert results["stock-reorder-suggestions"][0]["aiGenerated"] is True

    for route, key, suffix, empty_suffix in (
        ("stock-counts", "storeId", "store", None),
        ("stock-count-lines", "stockCountId", "count", "empty"),
        ("asset-audit-lines", "assetAuditId", "audit", "empty"),
        ("stock-reorder-suggestions", "storeId", "store", "annex"),
    ):
        response = client.get(API + route, params={key: f" m57-ls-{suffix} "})
        assert response.status_code == 200 and response.json()["items"] == results[route][:1]
        if empty_suffix is not None:
            empty = client.get(API + route, params={key: f"m57-ls-{empty_suffix}"})
            assert empty.status_code == 200 and empty.json()["total"] == 0
        for unknown in ("missing", f"m57-rv-{suffix}"):
            missing = client.get(API + route, params={key: unknown})
            assert missing.status_code == 404 and missing.json()["error"]["code"] == "not_found"
    page = client.get(API + "stock-counts", params={"page": 2, "pageSize": 1}).json()
    assert (page["page"], page["pageSize"], page["total"]) == (2, 1, 2)
    assert [row["id"] for row in page["items"]] == ["m57-ls-empty"]


def test_audit_permissions(client: TestClient, kc: FakeKeycloak, audit_db: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    for route in ROUTES[:-1]:
        assert client.get(API + route).status_code == 200, route
    assert client.get(API + ROUTES[-1]).status_code == 403
    sign_in(client, kc, **GUARDIAN)
    for route in ROUTES:
        assert client.get(API + route).status_code == 403, route
    sign_in(client, kc)
    switch = text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-ls' AND module_id = 'M57'")
    with audit_db.begin() as conn:
        enabled = conn.scalar(text("SELECT enabled FROM entitlements WHERE tenant_id = 'ten-ls' AND module_id = 'M57'"))
        conn.execute(switch, {"enabled": False})
    try:
        for route in ROUTES:
            response = client.get(API + route)
            assert response.status_code == 403 and response.json()["error"]["code"] == "module_disabled", route
    finally:
        with audit_db.begin() as conn:
            conn.execute(switch, {"enabled": enabled})


@pytest.mark.usefixtures("audit_db")
def test_audit_rls_and_grants(test_db: DbUrls) -> None:
    engine = create_engine(test_db.app_url)
    try:
        with engine.connect() as conn:
            for tenant, visible in (("", []), ("ten-ls", ["ten-ls"]), ("ten-rv", ["ten-rv"])):
                conn.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": tenant})
                for table in TABLES:
                    assert conn.scalars(select(table.c.tenant_id).distinct()).all() == visible
            for table in TABLES:
                flags = conn.execute(
                    text(
                        "SELECT relrowsecurity, relforcerowsecurity, has_table_privilege(oid, 'SELECT'), "
                        "has_table_privilege(oid, 'UPDATE'), has_table_privilege(oid, 'INSERT'), "
                        "has_table_privilege(oid, 'DELETE') FROM pg_class WHERE oid = to_regclass(:name)"
                    ),
                    {"name": table.name},
                ).one()
                assert tuple(flags) == (
                    True,
                    True,
                    True,
                    table in (COUNTS, SUGGESTIONS),
                    table in (COUNTS, COUNT_LINES),
                    False,
                )
    finally:
        engine.dispose()


def test_audit_constraints(audit_db: Engine) -> None:
    submitted = {"status": "submitted", "submitted_at": INSTANT, "submitted_by_staff_profile_id": PRIYA}
    approved = {
        **submitted,
        "status": "approved",
        "approved_at": INSTANT,
        "approved_by_staff_profile_id": "rp-ls-arjun-staff",
    }
    edited = {"decision": "edited", "decided_quantity": 10, "decided_at": INSTANT, "decided_by_staff_profile_id": PRIYA}
    # fmt: off
    checks: tuple[tuple[Table, str, list[dict[str, object]]], ...] = (
        (COUNTS, "count", [
            {"store_id": "m57-rv-store"}, {"status": "invalid"}, {"status": "planned"},
            {"started_at": None}, {"status": "submitted"},
            {"submitted_at": INSTANT}, {"submitted_by_staff_profile_id": PRIYA},
            {**submitted, "submitted_at": None},
            {**submitted, "submitted_by_staff_profile_id": None},
            {**submitted, "submitted_by_staff_profile_id": HELEN},
            {**submitted, "submitted_at": EARLIER},
            {"approved_at": INSTANT}, {"approved_by_staff_profile_id": PRIYA},
            {**approved, "approved_at": None},
            {**approved, "approved_by_staff_profile_id": None},
            {**approved, "approved_by_staff_profile_id": PRIYA},
            {**approved, "approved_by_staff_profile_id": HELEN},
            {**approved, "approved_at": EARLIER},
            {"updated_at": EARLIER},
        ]),
        (COUNT_LINES, "count-line", [
            {"stock_count_id": "m57-rv-count"},
            {"stock_item_id": "m57-rv-item"},
            {"counted_by_staff_profile_id": HELEN},
            {"expected_quantity": -1, "variance": 7},
            {"counted_quantity": -1, "variance": -8},
            {"variance": 1},
            {"note": None}, {"note": ""},
            {"note": " trailing "}, {"note": "\tuntrimmed"}, {"note": "\u00a0untrimmed"},
            {"counted_at": LATER},
        ]),
        (AUDITS, "audit", [
            {"institution_id": "ins-rv"},
            {"status": "other"}, {"status": "closed"}, {"closed_on": DAY},
            {"status": "closed", "closed_on": DAY - timedelta(days=1)},
            {"updated_at": EARLIER},
        ]),
        (AUDIT_LINES, "audit-line", [
            {"asset_audit_id": "m57-rv-audit"},
            {"asset_id": "m57-rv-mid"},
            {"checked_by_staff_profile_id": HELEN},
            {"result": "invalid"}, {"found_location_text": None}, {"result": "found"},
            {"found_location_text": ""}, {"found_location_text": "Annex "},
            {"result": "missing", "found_location_text": None}, {"result": "damaged", "found_location_text": None},
            {"note": " "}, {"photo_file_id": ""},
        ]),
        (SUGGESTIONS, "suggestion", [
            {"store_id": "m57-rv-store"},
            {"stock_item_id": "m57-rv-item"},
            {"suggested_quantity": 0}, {"suggested_quantity": 100_001},
            {"reasons": []}, {"reasons": ["a"] * 6},
            {"reasons": [" "]}, {"reasons": ["\ttrim"]},
            {"reasons": ["a" * 301]}, {"reasons": [None]},
            {"reasons": [["a", "b"]]}, {"reasons": ["\ufefftrim"]},
            {"decision": "invalid"}, {"decision": "accepted"},
            {"decided_at": INSTANT}, {"decided_by_staff_profile_id": PRIYA}, {"decided_quantity": 1},
            {**edited, "decision": "rejected"},
            {**edited, "decided_quantity": None},
            {**edited, "decided_quantity": 0},
            {**edited, "decided_quantity": 100_001},
            {**edited, "decided_at": None},
            {**edited, "decided_by_staff_profile_id": None},
            {**edited, "decided_by_staff_profile_id": HELEN},
            {**edited, "decided_at": EARLIER},
        ]),
    )
    # fmt: on
    for table, suffix, invalid_values in checks:
        for changes in invalid_values:
            with pytest.raises(IntegrityError), audit_db.begin() as conn:
                conn.execute(table.update().where(table.c.id == f"m57-ls-{suffix}").values(changes))


def test_audit_uniqueness(audit_db: Engine) -> None:
    with audit_db.connect() as conn:
        count_line = dict(
            conn.execute(select(COUNT_LINES).where(COUNT_LINES.c.id == "m57-ls-count-line")).mappings().one()
        )
        audit_line = dict(
            conn.execute(select(AUDIT_LINES).where(AUDIT_LINES.c.id == "m57-ls-audit-line")).mappings().one()
        )
    for changes in ({"stock_item_id": "m57-ls-other"}, {"client_id": UUID(int=1)}):
        with pytest.raises(IntegrityError), audit_db.begin() as conn:
            conn.execute(COUNT_LINES.insert().values({**count_line, "id": "m57-ls-duplicate", **changes}))
    with pytest.raises(IntegrityError), audit_db.begin() as conn:
        conn.execute(AUDIT_LINES.insert().values({**audit_line, "id": "m57-ls-duplicate"}))


def test_audits_downgrade_and_upgrade(postgres: None) -> None:
    name = f"nexus_test_{secrets.token_hex(4)}"
    url, password = create_test_database(name)
    engine = create_engine(url)
    try:
        table_names = {table.name for table in TABLES}
        migrate(url, password)
        downgrade(url, password, "0080_inventory")
        assert table_names.isdisjoint(inspect(engine).get_table_names())
        with engine.connect() as conn:
            assert conn.scalar(text("SELECT to_regprocedure('m57_reasons_ok(text[])')")) is None
        migrate(url, password)
        assert table_names <= set(inspect(engine).get_table_names())
    finally:
        engine.dispose()
        drop_test_database(name)
