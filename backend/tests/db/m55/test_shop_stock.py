"""Stock movement integration for shop till and order writes."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m55.test_shop import shop_db as shop_db
from tests.db.m60 import API, MANAGER, tenant_ids
from tests.fake_keycloak import FakeKeycloak


def test_shop_stock(client: TestClient, kc: FakeKeycloak, shop_db: Engine) -> None:
    sign_in(client, kc, **MANAGER)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    with shop_db.begin() as conn:
        ids = tenant_ids(conn, "ten-nb")
        conn.execute(
            text("""
            INSERT INTO inventory_stores (id, tenant_id, institution_id, name, code, active)
            SELECT 'm55-stock-' || tenant_id, tenant_id, id, 'Shop store', 'M55STOCK', false
            FROM institutions WHERE tenant_id IN ('ten-nb', 'ten-rv')
            """)
        )
        conn.execute(
            text("""
            INSERT INTO stock_items (id, tenant_id, sku, name, unit, reorder_level, reorder_quantity,
                unit_cost, currency, active)
            VALUES ('m55-item-nb', 'ten-nb', 'M55ITEM', 'Shop item', 'each', 0, 0, 100, 'INR', true),
                ('m55-item-rv', 'ten-rv', 'M55ITEM', 'Shop item', 'each', 0, 0, 100, 'INR', true)
            """)
        )
        conn.execute(
            text("""
            INSERT INTO stock_levels (tenant_id, store_id, stock_item_id, on_hand)
            VALUES ('ten-nb', 'm55-stock-ten-nb', 'm55-item-nb', 5),
                ('ten-rv', 'm55-stock-ten-rv', 'm55-item-rv', 8)
            """)
        )
        conn.execute(
            text("""
            UPDATE shop_variants SET stock_store_id='m55-stock-ten-nb', stock_item_id='m55-item-nb'
            WHERE id='m55-ten-nb-variant'
            """)
        )
        conn.execute(
            text("""
            INSERT INTO wallets (id, tenant_id, holder_kind, holder_ref_id, currency, status, updated_at)
            VALUES ('m55-wallet', 'ten-nb', 'learner', :profile, 'INR', 'active', now())
            """),
            {"profile": ids["learner_rp"]},
        )
        conn.execute(
            text("""
            INSERT INTO wallet_entries (id, tenant_id, wallet_id, kind, amount, currency, balance_after, at)
            VALUES ('m55-credit', 'ten-nb', 'm55-wallet', 'adjustment', 5000, 'INR', 5000, now())
            """)
        )

    line = {"variantId": "m55-ten-nb-variant", "quantity": 2, "unitPrice": 100}
    sale = {
        "campusId": ids["campus"],
        "kind": "sale",
        "returnsSaleId": None,
        "lines": [line, line],
        "total": 400,
        "currency": "INR",
        "payment": "wallet",
        "walletId": "m55-wallet",
        "at": (datetime.now(UTC) + timedelta(minutes=4)).isoformat().replace("+00:00", "Z"),
        "deviceId": "stock-till",
        "clientId": str(uuid4()),
    }

    def snapshot() -> tuple[int, ...]:
        with shop_db.connect() as conn:
            return tuple(
                conn.execute(
                    text("""
                SELECT (SELECT on_hand FROM stock_levels WHERE stock_item_id='m55-item-nb'),
                    (SELECT on_hand FROM stock_levels WHERE stock_item_id='m55-item-rv'),
                    (SELECT count(*) FROM stock_movements WHERE stock_item_id='m55-item-nb'),
                    (SELECT count(*) FROM shop_sales),
                    (SELECT count(*) FROM shop_sale_lines),
                    (SELECT count(*) FROM wallet_entries WHERE wallet_id='m55-wallet'),
                    (SELECT count(*) FROM audit_events)
                """)
                ).one()
            )

    def order() -> str:
        response = client.post(
            API + "shop-orders",
            headers={"Idempotency-Key": str(uuid4())},
            json={
                "campusId": ids["campus"],
                "learnerId": None,
                "lines": [{"variantId": line["variantId"], "quantity": 3}],
                "payment": "cash_on_collection",
                "providerReference": None,
            },
        )
        assert response.status_code == 201, response.text
        return str(response.json()["id"])

    def status(order_id: str, value: str) -> int:
        return client.patch(
            API + "shop-orders/" + order_id,
            json={"status": value},
            headers={"Idempotency-Key": str(uuid4())},
        ).status_code

    try:
        response = client.post(API + "shop-sales", json=sale)
        assert response.status_code == 201, response.text
        sale_id = response.json()["id"]
        issued = snapshot()
        assert issued[:3] == (1, 8, 1)
        with shop_db.connect() as conn:
            move = conn.execute(
                text("""
                SELECT id, kind, quantity, reason, occurred_at <= created_at AS valid_time
                FROM stock_movements WHERE stock_item_id='m55-item-nb'
                """)
            ).one()
            assert tuple(move)[1:] == ("issue", 4, sale_id, True)
            audit = conn.scalar(text("SELECT changes FROM audit_events WHERE target_id=:id"), {"id": move.id})
            assert audit and all(set(change) == {"field", "sensitive"} for change in audit)
        assert client.post(API + "shop-sales", json=sale).status_code == 200
        assert snapshot() == issued
        assert client.post(API + "shop-sales", json={**sale, "clientId": str(uuid4())}).status_code == 409
        assert snapshot() == issued
        response = client.post(
            API + "shop-sales",
            json={
                **sale,
                "clientId": str(uuid4()),
                "kind": "return",
                "returnsSaleId": sale_id,
                "lines": [{**line, "quantity": -4}],
                "total": -400,
            },
        )
        assert response.status_code == 201, response.text
        assert snapshot()[:3] == (5, 8, 2)
        with shop_db.connect() as conn:
            assert (
                conn.scalar(
                    text("SELECT quantity FROM stock_movements WHERE stock_item_id='m55-item-nb' AND kind='receipt'")
                )
                == 4
            )
        with shop_db.begin() as conn:
            conn.execute(text("UPDATE shop_variants SET stock_store_id=NULL WHERE id='m55-ten-nb-variant'"))
        assert client.post(API + "shop-sales", json={**sale, "clientId": str(uuid4())}).status_code == 201
        assert snapshot()[:3] == (5, 8, 2)
        with shop_db.begin() as conn:
            conn.execute(
                text("UPDATE shop_variants SET stock_store_id='m55-stock-ten-nb' WHERE id='m55-ten-nb-variant'")
            )
        assert status(order(), "cancelled") == 200
        first, second = order(), order()
        assert status(first, "ready") == status(second, "ready") == 200
        assert snapshot()[:3] == (5, 8, 2)
        assert status(first, "collected") == 200
        assert snapshot()[:3] == (2, 8, 3)
        assert status(second, "collected") == 409
        assert snapshot()[:3] == (2, 8, 3)
        assert client.get(API + "shop-orders/" + second).json()["status"] == "ready"
    finally:
        with shop_db.begin() as conn:
            conn.execute(
                text("UPDATE shop_variants SET stock_store_id=NULL, stock_item_id=NULL WHERE id='m55-ten-nb-variant'")
            )
            conn.execute(text("ALTER TABLE audit_events DISABLE TRIGGER USER"))
            conn.execute(
                text("""
                DELETE FROM audit_events WHERE tenant_id='ten-nb' AND action='m57.stockMovement.recorded'
                AND target_id IN (SELECT id FROM stock_movements WHERE stock_item_id='m55-item-nb')
                """)
            )
            conn.execute(text("ALTER TABLE audit_events ENABLE TRIGGER USER"))
            conn.execute(text("DELETE FROM stock_movements WHERE stock_item_id='m55-item-nb'"))
            conn.execute(text("DELETE FROM stock_levels WHERE stock_item_id IN ('m55-item-nb','m55-item-rv')"))
            conn.execute(text("DELETE FROM stock_items WHERE id IN ('m55-item-nb','m55-item-rv')"))
            conn.execute(text("DELETE FROM inventory_stores WHERE id IN ('m55-stock-ten-nb','m55-stock-ten-rv')"))
