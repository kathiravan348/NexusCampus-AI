"""Shop reads and database permissions."""

from collections.abc import Iterator
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.db.m60 import (
    API,
    GUARDIAN,
    MANAGER,
    TEACHER,
    TENANT_A,
    TENANT_B,
    grant_role_permission,
    revoke_role_permission,
    tenant_ids,
)
from tests.fake_keycloak import FakeKeycloak


def test_shop_migration_round_trip(postgres: None) -> None:
    name = f"nexus_test_{uuid4().hex[:8]}"
    owner_url, app_password = create_test_database(name)
    tables = {
        "shop_products",
        "shop_variants",
        "shop_orders",
        "shop_order_lines",
        "shop_sales",
        "shop_sale_lines",
        "restock_suggestions",
    }
    try:
        migrate(owner_url, app_password)
        engine = create_engine(owner_url)
        try:
            assert set(inspect(engine).get_table_names()) >= tables
            downgrade(owner_url, app_password, "0105_canteen")
            assert not tables.intersection(inspect(engine).get_table_names())
            migrate(owner_url, app_password)
            assert set(inspect(engine).get_table_names()) >= tables
        finally:
            engine.dispose()
    finally:
        drop_test_database(name)


@pytest.fixture
def shop_db(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        existing_keys = set(conn.scalars(text("SELECT key FROM idempotency_keys WHERE tenant_id = 'ten-nb'")))
        conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-nb'"))
        for tenant in (TENANT_A, TENANT_B):
            ids = tenant_ids(conn, tenant)
            conn.execute(
                text("""
                    INSERT INTO shop_products (id, tenant_id, name, category, campus_id, grade_levels,
                        active, created_at, updated_at)
                    VALUES (:id, :tenant, 'Uniform', 'uniform', :campus, '{}', true, now(), now())
                """),
                {"id": f"m55-{tenant}-product", "tenant": tenant, "campus": ids["campus"]},
            )
            conn.execute(
                text("""
                    INSERT INTO shop_variants (id, tenant_id, product_id, label, sku, price, currency, active)
                    VALUES (:id, :tenant, :product, 'Medium', 'UNIFORM-M', 100, 'INR', true)
                """),
                {"id": f"m55-{tenant}-variant", "tenant": tenant, "product": f"m55-{tenant}-product"},
            )
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            for table in ("shop_sale_lines", "shop_sales"):
                conn.execute(text(f"ALTER TABLE {table} DISABLE TRIGGER {table}_append_only"))
            for table in (
                "shop_sale_lines",
                "shop_sales",
                "shop_order_lines",
                "shop_orders",
                "restock_suggestions",
                "shop_variants",
                "shop_products",
            ):
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
            for table in ("shop_sale_lines", "shop_sales"):
                conn.execute(text(f"ALTER TABLE {table} ENABLE TRIGGER {table}_append_only"))
            conn.execute(text("DELETE FROM guardian_relationships WHERE id = 'm55-test-relationship'"))
            conn.execute(text("ALTER TABLE wallet_entries DISABLE TRIGGER wallet_entries_append_only"))
            conn.execute(text("DELETE FROM wallet_entries WHERE wallet_id = 'm55-wallet'"))
            conn.execute(text("ALTER TABLE wallet_entries ENABLE TRIGGER wallet_entries_append_only"))
            conn.execute(text("DELETE FROM wallets WHERE id = 'm55-wallet'"))
            conn.execute(text("DELETE FROM learners WHERE id LIKE 'm60-lrn-%'"))
            keys = set(conn.scalars(text("SELECT key FROM idempotency_keys WHERE tenant_id = 'ten-nb'")))
            for key in keys - existing_keys:
                conn.execute(
                    text("DELETE FROM idempotency_keys WHERE tenant_id = 'ten-nb' AND key = :key"), {"key": key}
                )
            conn.execute(text("UPDATE tenants SET region = 'us' WHERE id = 'ten-nb'"))
        engine.dispose()


def test_reads(client: TestClient, kc: FakeKeycloak, shop_db: Engine) -> None:
    sign_in(client, kc, **MANAGER)
    for path, query in (
        ("shop-products", "category=unknown"),
        ("shop-orders", "status=unknown"),
        ("shop-sales", "kind=unknown"),
        ("restock-suggestions", "decision=unknown"),
    ):
        response = client.get(API + path)
        assert response.status_code == 200, response.text
        assert client.get(API + path + "?" + query).status_code == 422
    assert client.get(API + "shop-products?active=true").json()["total"] == 1
    assert client.get(API + "shop-products/m55-ten-nb-product/variants").json()["total"] == 1
    assert client.get(API + "shop-products/m55-ten-rv-product/variants").status_code == 404
    assert client.get(API + "shop-orders/missing").status_code == 404


def test_constraints(shop_db: Engine, test_db: DbUrls) -> None:
    app = create_engine(test_db.app_url)
    try:
        with app.connect() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', false)"))
            conn.commit()
            assert conn.scalar(text("SELECT count(*) FROM shop_products")) == 1
            conn.rollback()
            for statement in (
                "UPDATE shop_sales SET total = 0",
                "UPDATE shop_sale_lines SET quantity = 1",
                "DELETE FROM shop_sales",
                "DELETE FROM shop_sale_lines",
                "TRUNCATE shop_sales",
                "TRUNCATE shop_sale_lines",
                "DELETE FROM shop_products",
                "DELETE FROM shop_variants",
                "DELETE FROM shop_orders",
                "DELETE FROM shop_order_lines",
                "DELETE FROM restock_suggestions",
                "INSERT INTO restock_suggestions (id) VALUES ('invalid')",
            ):
                with pytest.raises(ProgrammingError), conn.begin():
                    conn.execute(text(statement))
    finally:
        app.dispose()
    for change in (
        "name = ' '",
        "name = repeat('a', 121)",
        "category = 'invalid'",
        "grade_levels = ARRAY['a','a']",
        "grade_levels = ARRAY[' ']",
        "grade_levels = ARRAY[repeat('a', 21)]",
        "grade_levels = ARRAY(SELECT generate_series(1, 21)::text)",
        "updated_at = created_at - interval '1 day'",
    ):
        with pytest.raises(IntegrityError), shop_db.begin() as conn:
            conn.execute(text(f"UPDATE shop_products SET {change}"))  # noqa: S608
    for change in (
        "label = ' '",
        "label = repeat('a', 41)",
        "sku = 'lowercase'",
        "price = -1",
        "currency = 'inr'",
        "product_id = 'm55-ten-rv-product'",
    ):
        with pytest.raises(IntegrityError), shop_db.begin() as conn:
            conn.execute(text(f"UPDATE shop_variants SET {change} WHERE tenant_id = 'ten-nb'"))  # noqa: S608
    with pytest.raises(IntegrityError), shop_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO shop_variants (id, tenant_id, product_id, label, sku, price, currency, active)
                VALUES ('m55-duplicate', 'ten-nb', 'm55-ten-nb-product', 'Large', 'UNIFORM-M', 100, 'INR', true)
            """)
        )


def test_reader_scope_and_entitlement(client: TestClient, kc: FakeKeycloak, shop_db: Engine) -> None:
    with shop_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        conn.execute(
            text("""
                INSERT INTO shop_products (id, tenant_id, name, category, grade_levels, active, created_at, updated_at)
                VALUES ('m55-inactive', 'ten-nb', 'Book', 'books', '{}', false, now(), now())
            """)
        )
        conn.execute(
            text("""
                INSERT INTO shop_variants (id, tenant_id, product_id, label, sku, price, currency, active)
                VALUES ('m55-inactive-variant', 'ten-nb', 'm55-ten-nb-product', 'Large', 'UNIFORM-L', 100, 'INR', false)
            """)
        )
        conn.execute(
            text("""
                INSERT INTO shop_orders (id, tenant_id, campus_id, placed_by_person_id, total, currency,
                    status, payment, provider_reference, created_at, updated_at)
                VALUES ('m55-unrelated', 'ten-nb', :campus, 'unrelated', 100, 'INR',
                    'paid', 'online', 'unrelated-reference', now(), now())
            """),
            {"campus": ids["campus"]},
        )
        conn.execute(
            text("""
                INSERT INTO shop_order_lines (tenant_id, order_id, position, variant_id, quantity, unit_price)
                VALUES ('ten-nb', 'm55-unrelated', 0, 'm55-ten-nb-variant', 1, 100)
            """)
        )
    sign_in(client, kc, **GUARDIAN)
    assert client.get(API + "shop-products").json()["total"] == 1
    assert client.get(API + "shop-products?active=false").json()["total"] == 0
    assert client.get(API + "shop-products/m55-inactive/variants").status_code == 404
    assert client.get(API + "shop-products/m55-ten-nb-product/variants").json()["total"] == 1
    assert client.get(API + "shop-orders").json()["total"] == 0
    assert client.get(API + "shop-orders/m55-unrelated").status_code == 404
    assert client.get(API + "shop-sales").status_code == 403
    sign_in(client, kc, **MANAGER)
    assert client.get(API + "shop-products").json()["total"] == 2
    assert client.get(API + "shop-products/m55-ten-nb-product/variants").json()["total"] == 2
    assert client.get(API + "shop-orders/m55-unrelated").json()["providerReference"] == "unrelated-reference"
    assert client.get(API + "shop-orders?status=paid").json()["total"] == 1
    assert client.get(API + "shop-orders?learnerId=missing").json()["total"] == 0
    assert client.get(API + "shop-products?category=uniform").json()["total"] == 1
    assert client.get(API + "shop-products?campusId=missing").json()["total"] == 1
    with shop_db.begin() as conn:
        had_read = conn.scalar(
            text("""
                SELECT EXISTS (SELECT 1 FROM role_permissions
                    WHERE tenant_id = 'ten-nb' AND role_id = 'role-nb-teacher'
                    AND permission_code = 'm55.store.read')
            """)
        )
        revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m55.store.read")
    try:
        sign_in(client, kc, **TEACHER)
        assert client.get(API + "shop-products").status_code == 403
        assert client.get(API + "shop-sales").status_code == 403
    finally:
        if had_read:
            with shop_db.begin() as conn:
                grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m55.store.read")
    with shop_db.begin() as conn:
        conn.execute(text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-nb' AND module_id = 'M55'"))
    try:
        sign_in(client, kc, **MANAGER)
        response = client.get(API + "shop-products")
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "module_disabled"
    finally:
        with shop_db.begin() as conn:
            conn.execute(
                text("UPDATE entitlements SET enabled = true WHERE tenant_id = 'ten-nb' AND module_id = 'M55'")
            )
