"""Cash till replay and return cap."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m55.test_shop import shop_db as shop_db
from tests.db.m60 import API, MANAGER, tenant_ids
from tests.fake_keycloak import FakeKeycloak


def test_cash_return(client: TestClient, kc: FakeKeycloak, shop_db: Engine) -> None:
    sign_in(client, kc, **MANAGER)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    with shop_db.begin() as conn:
        ids = tenant_ids(conn, "ten-nb")
    body = {
        "campusId": ids["campus"],
        "kind": "sale",
        "returnsSaleId": None,
        "lines": [{"variantId": "m55-ten-nb-variant", "quantity": 2, "unitPrice": 100}],
        "total": 200,
        "currency": "INR",
        "payment": "cash",
        "walletId": None,
        "at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "clientId": str(uuid4()),
        "deviceId": "till-1",
    }
    response = client.post(API + "shop-sales", json=body)
    assert response.status_code == 201, response.text
    sale = response.json()
    replay = client.post(API + "shop-sales", json=body)
    assert replay.status_code == 200
    assert replay.json() == sale
    assert client.post(API + "shop-sales", json={**body, "deviceId": "till-2"}).status_code == 409
    returned = {
        **body,
        "kind": "return",
        "returnsSaleId": sale["id"],
        "clientId": str(uuid4()),
        "lines": [{"variantId": "m55-ten-nb-variant", "quantity": -2, "unitPrice": 100}],
        "total": -200,
    }
    response = client.post(API + "shop-sales", json=returned)
    assert response.status_code == 201, response.text
    return_id = response.json()["id"]
    assert client.post(API + "shop-sales", json={**returned, "clientId": str(uuid4())}).status_code == 409
    future = (datetime.now(UTC) + timedelta(hours=1)).isoformat().replace("+00:00", "Z")
    assert client.post(API + "shop-sales", json={**body, "clientId": str(uuid4()), "at": future}).status_code == 409
    with pytest.raises(IntegrityError), shop_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO shop_sale_lines (tenant_id, sale_id, position, variant_id, quantity, unit_price)
                VALUES ('ten-nb', :sale, 1, 'm55-ten-nb-variant', 1, 100)
            """),
            {"sale": return_id},
        )
    with pytest.raises(IntegrityError), shop_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO shop_sales (id, tenant_id, campus_id, kind, total, currency, payment,
                    at, client_id, recorded_by_staff_profile_id)
                VALUES ('m55-invalid-sale', 'ten-nb', :campus, 'sale', -1, 'INR', 'cash',
                    now(), :client, :staff)
            """),
            {"campus": ids["campus"], "client": uuid4(), "staff": ids["staff1"]},
        )
    for kind, original, total, currency, payment in (
        ("unknown", None, 100, "INR", "cash"),
        ("return", None, -100, "INR", "cash"),
        ("sale", sale["id"], 100, "INR", "cash"),
        ("return", "m55-invalid-sale", -100, "INR", "cash"),
        ("return", sale["id"], 100, "INR", "cash"),
        ("sale", None, 100, "inr", "cash"),
        ("sale", None, 100, "INR", "online"),
        ("sale", None, 100, "INR", "wallet"),
    ):
        with pytest.raises(IntegrityError), shop_db.begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO shop_sales (id, tenant_id, campus_id, kind, returns_sale_id, total, currency,
                        payment, at, client_id, recorded_by_staff_profile_id)
                    VALUES ('m55-invalid-sale', 'ten-nb', :campus, :kind, :original, :total, :currency,
                        :payment, now(), :client, :staff)
                """),
                {
                    "campus": ids["campus"],
                    "kind": kind,
                    "original": original,
                    "total": total,
                    "currency": currency,
                    "payment": payment,
                    "client": uuid4(),
                    "staff": ids["staff1"],
                },
            )
    for position, quantity, price, variant in (
        (30, 1, 100, "m55-ten-nb-variant"),
        (1, 0, 100, "m55-ten-nb-variant"),
        (1, 21, 100, "m55-ten-nb-variant"),
        (1, 1, -1, "m55-ten-nb-variant"),
        (1, 1, 100, "m55-ten-rv-variant"),
    ):
        with pytest.raises(IntegrityError), shop_db.begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO shop_sale_lines (tenant_id, sale_id, position, variant_id, quantity, unit_price)
                    VALUES ('ten-nb', :sale, :position, :variant, :quantity, :price)
                """),
                {"sale": sale["id"], "position": position, "variant": variant, "quantity": quantity, "price": price},
            )
    for statement in (
        "UPDATE shop_sales SET total = 0",
        "DELETE FROM shop_sales",
        "TRUNCATE shop_sales CASCADE",
        "UPDATE shop_sale_lines SET quantity = 1",
        "DELETE FROM shop_sale_lines",
        "TRUNCATE shop_sale_lines",
    ):
        with pytest.raises(ProgrammingError, match="append-only"), shop_db.begin() as conn:
            conn.execute(text(statement))


def test_wallet_sale_and_refund(client: TestClient, kc: FakeKeycloak, shop_db: Engine) -> None:
    sign_in(client, kc, **MANAGER)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    with shop_db.begin() as conn:
        ids = tenant_ids(conn, "ten-nb")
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
    body = {
        "campusId": ids["campus"],
        "kind": "sale",
        "returnsSaleId": None,
        "lines": [{"variantId": "m55-ten-nb-variant", "quantity": 2, "unitPrice": 100}],
        "total": 200,
        "currency": "INR",
        "payment": "wallet",
        "walletId": "m55-wallet",
        "at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "clientId": str(uuid4()),
        "deviceId": "till-1",
    }
    response = client.post(API + "shop-sales", json=body)
    assert response.status_code == 201, response.text
    sale = response.json()
    with shop_db.begin() as conn:
        entry = conn.execute(
            text("SELECT amount, balance_after FROM wallet_entries WHERE id = :id"), {"id": sale["walletEntryId"]}
        ).one()
        assert entry == (-200, 300)
    returned = {
        **body,
        "kind": "return",
        "returnsSaleId": sale["id"],
        "clientId": str(uuid4()),
        "lines": [{"variantId": "m55-ten-nb-variant", "quantity": -2, "unitPrice": 100}],
        "total": -200,
    }
    assert client.post(API + "shop-sales", json={**returned, "payment": "cash", "walletId": None}).status_code == 409
    assert client.post(API + "shop-sales", json={**returned, "walletId": "wrong-wallet"}).status_code == 409
    refund = client.post(API + "shop-sales", json=returned)
    assert refund.status_code == 201, refund.text
    with shop_db.begin() as conn:
        entry = conn.execute(
            text("SELECT kind, amount, balance_after FROM wallet_entries WHERE id = :id"),
            {"id": refund.json()["walletEntryId"]},
        ).one()
        assert entry == ("refund", 200, 500)
    response = client.post(
        API + "shop-sales",
        json={
            **body,
            "clientId": str(uuid4()),
            "lines": [{"variantId": "m55-ten-nb-variant", "quantity": 6, "unitPrice": 100}],
            "total": 600,
        },
    )
    assert response.status_code == 409
