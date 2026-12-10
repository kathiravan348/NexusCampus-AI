"""M57 route contracts, depreciation and PostgreSQL invariants."""

import secrets
from collections.abc import Iterator
from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, Table, create_engine, inspect, select, text
from sqlalchemy.exc import IntegrityError

from nexus.modules.m57 import service
from nexus.modules.m57.schemas import AssetOut, InventoryStoreOut, StockItemOut, StockMovementOut
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.db.m57 import (
    ASSETS,
    CLIENT_ID,
    HELEN,
    INSTANT,
    ITEMS,
    LEVELS,
    MOVEMENTS,
    PRIYA,
    STORES,
    TABLES,
    seed_inventory,
)
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
GUARDIAN = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}
READ_ROUTES = ("inventory-stores", "stock-items", "stock-movements", "stock-levels", "assets", "assets/m57-ls-mid")
MANAGE_ROUTE = "asset-depreciations"


@pytest.fixture
def inventory(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    try:
        with engine.begin() as conn:
            seed_inventory(conn, "ls", PRIYA)
            seed_inventory(conn, "rv", HELEN)
        yield engine
    finally:
        with engine.begin() as conn:
            for table in reversed(TABLES):
                column = table.c.store_id if table is LEVELS else table.c.id
                conn.execute(table.delete().where(column.like("m57-%")))
        engine.dispose()


def test_inventory_routes(client: TestClient, kc: FakeKeycloak, inventory: Engine) -> None:
    sign_in(client, kc)
    stores = client.get(API + "inventory-stores", params={"page": 2, "pageSize": 1})
    assert stores.status_code == 200
    page = stores.json()
    assert (page["page"], page["pageSize"], page["total"]) == (2, 1, 2)
    assert InventoryStoreOut.model_validate(page["items"][0]).id == "m57-ls-store"
    items = client.get(API + "stock-items")
    assert items.status_code == 200
    assert [StockItemOut.model_validate(row).sku for row in items.json()["items"]] == ["TAPE", "PENS"]
    filters = {"storeId": " m57-ls-store ", "stockItemId": "m57-ls-item"}
    movements = client.get(API + "stock-movements", params=filters)
    assert movements.status_code == 200 and movements.json()["total"] == 1
    payload = movements.json()["items"][0]
    assert StockMovementOut.model_validate(payload).client_id == CLIENT_ID
    assert payload["occurredAt"] == "2026-12-10T20:00:00Z"
    assert client.get(API + "stock-movements", params={**filters, "stockItemId": "m57-ls-other"}).json()["total"] == 0
    assert client.get(API + "stock-movements", params={**filters, "storeId": "m57-ls-annex"}).json()["total"] == 0

    def level() -> dict[str, object]:
        response = client.get(API + "stock-levels", params={"storeId": "m57-ls-store"})
        assert response.status_code == 200 and response.json()["total"] == 1
        row: dict[str, object] = response.json()["items"][0]
        return row

    assert level() == {
        "tenantId": "ten-ls",
        "storeId": "m57-ls-store",
        "stockItemId": "m57-ls-item",
        "onHand": 7,
        "belowReorder": True,
    }
    assert client.get(API + "stock-levels", params={"storeId": "m57-ls-annex"}).json()["total"] == 0
    with inventory.begin() as conn:
        conn.execute(ITEMS.update().where(ITEMS.c.id == "m57-ls-item").values(reorder_level=7))
    assert level()["belowReorder"] is False

    assets = client.get(API + "assets")
    assert assets.status_code == 200 and assets.json()["total"] == 6
    assert all(AssetOut.model_validate(row).tenant_id == "ten-ls" for row in assets.json()["items"])
    detail = client.get(API + "assets/m57-ls-mid")
    assert detail.status_code == 200
    row = next(row for row in assets.json()["items"] if row["id"] == "m57-ls-mid")
    assert detail.json() == row
    assert row["photoFileId"] == "opaque-photo-file-id"
    assert "url" not in row and "storageKey" not in row

    for route, query in (
        ("stock-movements", {"storeId": "m57-rv-store"}),
        ("stock-movements", {"stockItemId": "m57-rv-item"}),
        ("stock-levels", {"storeId": "m57-rv-store"}),
        (MANAGE_ROUTE, {"assetId": "m57-rv-mid"}),
    ):
        for params in (query, dict.fromkeys(query, "missing")):
            response = client.get(API + route, params=params)
            assert response.status_code == 404 and response.json()["error"]["code"] == "not_found"
    for asset_id in ("missing", "m57-rv-mid"):
        assert client.get(API + f"assets/{asset_id}").status_code == 404


@pytest.mark.usefixtures("inventory")
def test_depreciation(client: TestClient, kc: FakeKeycloak, monkeypatch: pytest.MonkeyPatch) -> None:
    class Clock:
        @staticmethod
        def now(tz: object) -> datetime:
            assert tz is UTC
            return INSTANT

    monkeypatch.setattr(service, "datetime", Clock)
    sign_in(client, kc)
    response = client.get(API + MANAGE_ROUTE)
    assert response.status_code == 200 and response.json()["total"] == 5
    rows = response.json()["items"]
    assert [(row["assetId"], row["asOf"], row["accumulated"], row["bookValue"]) for row in rows] == [
        ("m57-ls-capped", "2026-12-11", 1000, 100),
        ("m57-ls-disposed", "2026-05-01", 300, 800),
        ("m57-ls-half", "2026-12-11", 3, 102),
        ("m57-ls-mid", "2026-12-11", 200, 900),
        ("m57-ls-zero", "2026-12-11", 0, 1100),
    ]
    assert client.get(API + MANAGE_ROUTE, params={"assetId": "m57-ls-none"}).json()["total"] == 0
    assert client.get(API + MANAGE_ROUTE, params={"assetId": "m57-ls-mid"}).json()["items"] == [rows[3]]
    assert client.get(API + MANAGE_ROUTE, params={"page": 2, "pageSize": 2}).json()["items"] == rows[2:4]
    past_end = client.get(API + MANAGE_ROUTE, params={"page": 8, "pageSize": 1}).json()
    assert past_end["items"] == [] and past_end["total"] == 5


def test_permissions_and_entitlement(client: TestClient, kc: FakeKeycloak, inventory: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    for route in READ_ROUTES:
        assert client.get(API + route).status_code == 200, route
    assert client.get(API + MANAGE_ROUTE).status_code == 403
    sign_in(client, kc, **GUARDIAN)
    for route in (*READ_ROUTES, MANAGE_ROUTE):
        assert client.get(API + route).status_code == 403, route
    sign_in(client, kc)
    switch = text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-ls' AND module_id = 'M57'")
    with inventory.begin() as conn:
        enabled = conn.scalar(text("SELECT enabled FROM entitlements WHERE tenant_id = 'ten-ls' AND module_id = 'M57'"))
        conn.execute(switch, {"enabled": False})
    try:
        for route in (*READ_ROUTES, MANAGE_ROUTE):
            response = client.get(API + route)
            assert response.status_code == 403 and response.json()["error"]["code"] == "module_disabled", route
    finally:
        with inventory.begin() as conn:
            conn.execute(switch, {"enabled": enabled})


@pytest.mark.usefixtures("inventory")
def test_forced_rls_and_grants(test_db: DbUrls) -> None:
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
                    table in (LEVELS, ASSETS),
                    table in (MOVEMENTS, LEVELS),
                    False,
                )
    finally:
        engine.dispose()


def test_inventory_constraints(inventory: Engine) -> None:
    invalid_movements: list[dict[str, object]] = [
        {"store_id": "m57-rv-store"},
        {"stock_item_id": "m57-rv-item"},
        {"recorded_by_staff_profile_id": HELEN},
        {"quantity": 0},
        {"quantity": -1},
        {"kind": "transfer_out"},
        {"counterpart_store_id": "m57-ls-annex"},
        {"kind": "transfer_in", "counterpart_store_id": "m57-ls-store"},
        {"kind": "transfer_in", "counterpart_store_id": "m57-rv-store"},
        {"issued_to_staff_profile_id": PRIYA},
        {"kind": "adjustment", "quantity": -1},
        {"kind": "count_correction"},
        {"reason": " "},
        {"reason": " untrimmed"},
        {"occurred_at": datetime(2026, 12, 11, tzinfo=UTC)},
    ]
    invalid_assets: list[dict[str, object]] = [
        {"tag": "CAPPED"},
        {"tag": "a12"},
        {"institution_id": "ins-rv"},
        {"custodian_staff_profile_id": HELEN},
        {"useful_life_months": None},
        {"depreciation_method": "none"},
        {"useful_life_months": 601},
        {"status": "disposed"},
        {"disposed_on": date(2026, 12, 1)},
        {"status": "disposed", "disposed_on": date(2026, 10, 1)},
        {"residual_value": 1101},
        {"purchase_cost": 0},
        {"location_text": ""},
        {"photo_file_id": ""},
    ]
    checks: tuple[tuple[Table, str, list[dict[str, object]]], ...] = (
        (STORES, "m57-ls-store", [{"code": "ANNEX"}, {"code": "a!"}, {"institution_id": "ins-rv"}]),
        (ITEMS, "m57-ls-item", [{"sku": "PENS"}, {"reorder_level": -1}, {"reorder_quantity": -1}, {"unit_cost": -1}]),
        (MOVEMENTS, "m57-ls-receipt", invalid_movements),
        (ASSETS, "m57-ls-mid", invalid_assets),
    )
    for table, row_id, updates in checks:
        for values in updates:
            with pytest.raises(IntegrityError), inventory.begin() as conn:
                conn.execute(table.update().where(table.c.id == row_id).values(values))
    with pytest.raises(IntegrityError), inventory.begin() as conn:
        conn.execute(LEVELS.update().where(LEVELS.c.store_id == "m57-ls-store").values(on_hand=-1))
    with inventory.connect() as conn:
        movement = dict(conn.execute(select(MOVEMENTS).where(MOVEMENTS.c.id == "m57-ls-receipt")).mappings().one())
    with pytest.raises(IntegrityError), inventory.begin() as conn:
        conn.execute(MOVEMENTS.insert().values({**movement, "id": "m57-ls-duplicate"}))
    with inventory.begin() as conn:
        conn.execute(
            MOVEMENTS.update()
            .where(MOVEMENTS.c.id == "m57-ls-receipt")
            .values(
                kind="adjustment",
                quantity=-1,
                reason="Counted one fewer",
            )
        )


def test_inventory_downgrade_and_upgrade(postgres: None) -> None:
    name = f"nexus_test_{secrets.token_hex(4)}"
    url, password = create_test_database(name)
    engine = create_engine(url)
    try:
        table_names = {table.name for table in TABLES}
        migrate(url, password)
        downgrade(url, password, "0079_cover")
        assert table_names.isdisjoint(inspect(engine).get_table_names())
        migrate(url, password)
        assert table_names <= set(inspect(engine).get_table_names())
    finally:
        engine.dispose()
        drop_test_database(name)
