"""Catalogue, order and decision writes."""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import IntegrityError

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m55.test_shop import shop_db as shop_db
from tests.db.m60 import API, GUARDIAN, MANAGER, tenant_ids
from tests.db.m60.test_visitor_writes import _post
from tests.fake_keycloak import FakeKeycloak


def test_catalogue_orders(client: TestClient, kc: FakeKeycloak, shop_db: Engine) -> None:
    sign_in(client, kc, **MANAGER)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    body: dict[str, object] = {
        "campusId": None,
        "name": "Books",
        "category": "books",
        "gradeLevels": [],
        "active": True,
    }
    assert client.post(API + "shop-products", json=body).status_code == 422
    headers = {"Idempotency-Key": str(uuid4())}
    response = client.post(API + "shop-products", json=body, headers=headers)
    assert response.status_code == 201, response.text
    assert client.post(API + "shop-products", json=body, headers=headers).json() == response.json()
    product = response.json()["id"]
    response = client.patch(
        API + f"shop-products/{product}", json={"gradeLevels": ["8"]}, headers={"Idempotency-Key": str(uuid4())}
    )
    assert response.status_code == 200, response.text
    assert response.json()["gradeLevels"] == ["8"]
    response = client.patch(API + f"shop-products/{product}", json={}, headers={"Idempotency-Key": str(uuid4())})
    assert response.status_code == 422
    variant = {"label": "Kit", "sku": "KIT", "price": 100, "currency": "INR", "stockItemId": None, "active": True}
    row = _post(client, f"shop-products/{product}/variants", variant, 201).json()
    _post(client, f"shop-products/{product}/variants", variant, 409)
    response = client.patch(
        API + f"shop-variants/{row['id']}", json={"label": "Large"}, headers={"Idempotency-Key": str(uuid4())}
    )
    assert response.status_code == 200, response.text
    assert response.json()["label"] == "Large"
    with shop_db.begin() as conn:
        ids = tenant_ids(conn, "ten-nb")
    order = _post(
        client,
        "shop-orders",
        {
            "campusId": ids["campus"],
            "learnerId": None,
            "lines": [{"variantId": row["id"], "quantity": 2}],
            "payment": "cash_on_collection",
            "providerReference": None,
        },
        201,
    ).json()
    assert order["status"] == "placed"
    assert order["total"] == 200
    for status in ("ready", "collected"):
        response = client.patch(
            API + f"shop-orders/{order['id']}", json={"status": status}, headers={"Idempotency-Key": str(uuid4())}
        )
        assert response.status_code == 200, response.text
        assert response.json()["status"] == status
        response = client.patch(
            API + f"shop-orders/{order['id']}", json={"status": status}, headers={"Idempotency-Key": str(uuid4())}
        )
        assert response.status_code == 409
    _post(client, f"shop-orders/{order['id']}/cancel", {}, 409)
    for change in (
        "status = 'unknown'",
        "payment = 'unknown'",
        "total = -1",
        "currency = 'inr'",
        "payment = 'wallet'",
        "payment = 'online'",
        "payment = 'online', provider_reference = ' '",
        "payment = 'online', provider_reference = repeat('a', 101)",
        "collected_at = NULL",
        "updated_at = created_at - interval '1 day'",
    ):
        with pytest.raises(IntegrityError), shop_db.begin() as conn:
            conn.execute(text(f"UPDATE shop_orders SET {change} WHERE id = :id"), {"id": order["id"]})  # noqa: S608
    for change in (
        "position = 30",
        "quantity = 0",
        "quantity = 21",
        "unit_price = -1",
        "variant_id = 'm55-ten-rv-variant'",
    ):
        with pytest.raises(IntegrityError), shop_db.begin() as conn:
            conn.execute(
                text(f"UPDATE shop_order_lines SET {change} WHERE order_id = :id"),  # noqa: S608
                {"id": order["id"]},
            )
    with shop_db.begin() as conn:
        conn.execute(
            text("""
            INSERT INTO restock_suggestions (id, tenant_id, campus_id, lines, reasons, decision, created_at)
            VALUES ('m55-restock', 'ten-nb', :campus,
                jsonb_build_array(jsonb_build_object('variantId', 'm55-ten-nb-variant', 'suggestedQuantity', 1)),
                ARRAY['Sales'], 'pending', now())
        """),
            {"campus": ids["campus"]},
        )
    _post(
        client,
        "restock-suggestions/m55-restock/decide",
        {"decision": "edited", "lines": [{"variantId": "m55-ten-rv-variant", "suggestedQuantity": 2}]},
        404,
    )
    _post(
        client,
        "restock-suggestions/m55-restock/decide",
        {"decision": "edited", "lines": [{"variantId": row["id"], "suggestedQuantity": 2}]},
        200,
    )
    _post(client, "restock-suggestions/m55-restock/decide", {"decision": "accepted"}, 409)
    for change in (
        "lines = '{}'::jsonb",
        "reasons = '{}'",
        "reasons = ARRAY[' ']",
        "reasons = ARRAY[repeat('a', 301)]",
        "reasons = ARRAY['a','b','c','d','e','f']",
        "decision = 'unknown'",
        "decision = 'pending'",
        "decided_at = NULL",
        "decided_by_staff_profile_id = NULL",
        "decided_at = created_at - interval '1 day'",
    ):
        with pytest.raises(IntegrityError), shop_db.begin() as conn:
            conn.execute(text(f"UPDATE restock_suggestions SET {change}"))  # noqa: S608
    response = client.patch(
        API + f"shop-variants/{row['id']}", json={"active": False}, headers={"Idempotency-Key": str(uuid4())}
    )
    assert response.status_code == 200
    _post(
        client,
        "shop-orders",
        {
            "campusId": ids["campus"],
            "learnerId": None,
            "lines": [{"variantId": row["id"], "quantity": 1}],
            "payment": "cash_on_collection",
            "providerReference": None,
        },
        409,
    )


def test_guardian_wallet_and_online(client: TestClient, kc: FakeKeycloak, shop_db: Engine) -> None:
    with shop_db.begin() as conn:
        ids = tenant_ids(conn, "ten-nb")
        conn.execute(
            text("""
                INSERT INTO guardian_relationships (id, tenant_id, guardian_person_id, learner_person_id,
                    kind, parental_responsibility, lives_with_learner, contact_priority, pickup_right, effective_from)
                SELECT 'm55-test-relationship', l.tenant_id, u.person_id, l.person_id, 'parent', true, true, 1,
                    'not_allowed', '2000-01-01'
                FROM learners l JOIN users u ON u.tenant_id = l.tenant_id AND u.email = :email
                WHERE l.id = :learner
            """),
            {"email": GUARDIAN["email"], "learner": ids["learner"]},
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
                VALUES ('m55-credit', 'ten-nb', 'm55-wallet', 'adjustment', 500, 'INR', 500, now())
            """)
        )
    sign_in(client, kc, **GUARDIAN)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    body = {
        "campusId": ids["campus"],
        "learnerId": ids["learner"],
        "lines": [{"variantId": "m55-ten-nb-variant", "quantity": 2}],
        "payment": "wallet",
        "providerReference": None,
    }
    wallet_order = _post(client, "shop-orders", body, 201).json()
    assert wallet_order["status"] == "paid"
    with shop_db.begin() as conn:
        entry = conn.execute(
            text("SELECT amount, balance_after FROM wallet_entries WHERE id = :id"),
            {"id": wallet_order["walletEntryId"]},
        ).one()
        assert entry == (-200, 300)
    _post(client, f"shop-orders/{wallet_order['id']}/cancel", {}, 409)
    online_body = {**body, "payment": "online", "providerReference": "payment-reference"}
    headers = {"Idempotency-Key": str(uuid4())}
    response = client.post(API + "shop-orders", json=online_body, headers=headers)
    assert response.status_code == 201, response.text
    online = response.json()
    assert online["providerReference"] is None
    assert client.post(API + "shop-orders", json=online_body, headers=headers).json() == online
    assert client.get(API + f"shop-orders/{online['id']}").json()["providerReference"] is None
    response = client.get(API + "shop-orders?status=paid")
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 2
    assert all(item["providerReference"] is None for item in response.json()["items"])
    cash = _post(client, "shop-orders", {**body, "payment": "cash_on_collection"}, 201).json()
    assert cash["status"] == "placed"
    assert _post(client, f"shop-orders/{cash['id']}/cancel", {}, 200).json()["status"] == "cancelled"
    _post(client, "shop-orders", {**body, "learnerId": None}, 404)
    _post(client, "shop-orders", {**body, "learnerId": "missing"}, 404)
    _post(client, "shop-products", {}, 403)
    sign_in(client, kc, **MANAGER)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    assert client.get(API + f"shop-orders/{online['id']}").json()["providerReference"] == "payment-reference"
    _post(client, f"shop-orders/{wallet_order['id']}/cancel", {}, 200)
    with shop_db.begin() as conn:
        entry = conn.execute(
            text(
                "SELECT kind, amount, balance_after FROM wallet_entries WHERE wallet_id = 'm55-wallet' "
                "ORDER BY seq DESC LIMIT 1"
            )
        ).one()
        assert entry == ("refund", 200, 500)
