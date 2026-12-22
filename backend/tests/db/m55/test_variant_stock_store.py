"""Variant store links and their database boundary."""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import IntegrityError

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m55.test_shop import shop_db as shop_db
from tests.db.m60 import API, GUARDIAN, MANAGER
from tests.fake_keycloak import FakeKeycloak


def test_variant_stock_store(client: TestClient, kc: FakeKeycloak, shop_db: Engine, test_db: DbUrls) -> None:
    with shop_db.begin() as conn:
        conn.execute(
            text("""
            INSERT INTO inventory_stores (id, tenant_id, institution_id, name, code, active)
            SELECT 'm55-store-' || tenant_id, tenant_id, id, 'Shop store', 'M55SHOP', true
            FROM institutions WHERE tenant_id IN ('ten-nb', 'ten-rv')
            """)
        )
        conn.execute(
            text("""
            INSERT INTO inventory_stores (id, tenant_id, institution_id, name, code, active)
            SELECT 'm55-store-inactive', tenant_id, id, 'Inactive store', 'M55OFF', false
            FROM institutions WHERE tenant_id = 'ten-nb'
            """)
        )
        conn.execute(
            text("""
            INSERT INTO stock_items (id, tenant_id, sku, name, unit, reorder_level, reorder_quantity,
                unit_cost, currency, active)
            VALUES ('m55-stock-item', 'ten-nb', 'M55ITEM', 'Shop item', 'each', 0, 0, 100, 'INR', true)
            """)
        )
    try:
        sign_in(client, kc, **MANAGER)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        path = API + "shop-products/m55-ten-nb-product/variants"
        body = {
            "label": "Book",
            "sku": "M55-BOOK",
            "price": 100,
            "currency": "INR",
            "stockItemId": "m55-stock-item",
            "stockStoreId": "m55-store-ten-nb",
            "active": True,
        }
        response = client.post(path, json=body, headers={"Idempotency-Key": str(uuid4())})
        assert response.status_code == 201, response.text
        assert response.json()["stockStoreId"] == "m55-store-ten-nb"
        variant_path = API + "shop-variants/" + response.json()["id"]
        for store in (None, "m55-store-ten-nb"):
            response = client.patch(
                variant_path, json={"stockStoreId": store}, headers={"Idempotency-Key": str(uuid4())}
            )
            assert response.status_code == 200, response.text
            assert response.json()["stockStoreId"] == store
        for store in ("m55-store-inactive", "m55-store-ten-rv"):
            response = client.patch(
                variant_path, json={"stockStoreId": store}, headers={"Idempotency-Key": str(uuid4())}
            )
            assert response.status_code == 422, response.text
            assert "stockStoreId" in response.text
        response = client.post(
            path,
            json={**body, "sku": "M55-NO-ITEM", "stockItemId": None},
            headers={"Idempotency-Key": str(uuid4())},
        )
        assert response.status_code == 422, response.text
        assert "stockStoreId" in response.text
        sign_in(client, kc, **GUARDIAN)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        response = client.patch(variant_path, json={"stockStoreId": None}, headers={"Idempotency-Key": str(uuid4())})
        assert response.status_code == 403, response.text
        with shop_db.connect() as conn:
            assert (
                conn.scalar(text("SELECT stock_store_id FROM shop_variants WHERE sku = 'M55-BOOK'"))
                == "m55-store-ten-nb"
            )
        with pytest.raises(IntegrityError, match="stock_store_requires_item"), shop_db.begin() as conn:
            conn.execute(
                text("UPDATE shop_variants SET stock_store_id = 'm55-store-ten-nb' WHERE id = 'm55-ten-nb-variant'")
            )
        app = create_engine(test_db.app_url)
        try:
            with app.connect() as conn:
                grants = conn.scalars(
                    text("""
                    SELECT column_name FROM information_schema.column_privileges
                    WHERE table_name = 'shop_variants' AND grantee = 'nexus_app' AND privilege_type = 'UPDATE'
                    """)
                )
                assert set(grants) == {"label", "price", "active", "stock_store_id"}
        finally:
            app.dispose()
    finally:
        with shop_db.begin() as conn:
            conn.execute(text("DELETE FROM shop_variants WHERE sku = 'M55-BOOK'"))
            conn.execute(text("DELETE FROM inventory_stores WHERE id LIKE 'm55-store-%'"))
            conn.execute(text("DELETE FROM stock_items WHERE id = 'm55-stock-item'"))
