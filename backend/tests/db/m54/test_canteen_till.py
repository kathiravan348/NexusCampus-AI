"""Till cash sale and device replay."""

import asyncio
from datetime import UTC, datetime, timedelta
from typing import cast
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import ProgrammingError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.core.vault import key_name
from tests.db.auth_fixtures import sign_in
from tests.db.m54.test_canteen import canteen_db as canteen_db
from tests.db.m60 import API, MANAGER
from tests.fake_keycloak import FakeKeycloak


def test_cash_and_replay(client: TestClient, kc: FakeKeycloak, canteen_db: Engine) -> None:
    sign_in(client, kc, **MANAGER)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    with canteen_db.connect() as conn:
        campus = conn.execute(text("SELECT campus_id FROM daily_menus WHERE id = 'm54-ten-nb-menu'")).scalar_one()
    body = {
        "campusId": campus,
        "buyerKind": "guest",
        "buyerRefId": None,
        "lines": [{"itemId": "m54-ten-nb-item", "quantity": 2, "unitPrice": 100}],
        "total": 200,
        "currency": "INR",
        "payment": "cash",
        "at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "clientId": str(uuid4()),
        "deviceId": "till-1",
        "overrideReason": None,
    }
    response = client.post(API + "pos-sales", json=body)
    assert response.status_code == 201, response.text
    replay = client.post(API + "pos-sales", json=body)
    assert replay.status_code == 200, replay.text
    assert replay.json() == response.json()
    assert client.post(API + "pos-sales", json={**body, "deviceId": "till-2"}).status_code == 409
    assert client.post(API + "pos-sales", json={**body, "total": 201}).status_code == 422
    for statement in (
        "UPDATE pos_sales SET total = 0",
        "DELETE FROM pos_sales",
        "TRUNCATE pos_sales CASCADE",
        "UPDATE pos_sale_lines SET quantity = 1",
        "DELETE FROM pos_sale_lines",
        "TRUNCATE pos_sale_lines",
    ):
        with pytest.raises(ProgrammingError, match="append-only"), canteen_db.begin() as conn:
            conn.execute(text(statement))


def test_wallet_and_allergy(client: TestClient, kc: FakeKeycloak, canteen_db: Engine) -> None:
    sign_in(client, kc, **MANAGER)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    cipher: FieldCipher = cast(FastAPI, client.app).state.field_cipher
    sealed = asyncio.run(cipher.encrypt(key_name("ten-nb", "field_health"), "allergies.allergen", "Test milk"))
    with canteen_db.begin() as conn:
        campus = conn.scalar(text("SELECT campus_id FROM daily_menus WHERE id = 'm54-ten-nb-menu'"))
        learner, profile = conn.execute(
            text("SELECT id, role_profile_id FROM learners WHERE tenant_id = 'ten-nb' ORDER BY id LIMIT 1")
        ).one()
        conn.execute(
            text("""
                INSERT INTO wallets (id, tenant_id, holder_kind, holder_ref_id, currency, status, updated_at)
                VALUES ('m54-wallet', 'ten-nb', 'learner', :profile, 'INR', 'active', now())
            """),
            {"profile": profile},
        )
        conn.execute(
            text("""
                INSERT INTO wallet_entries (id, tenant_id, wallet_id, kind, amount, currency, balance_after, at)
                VALUES ('m54-credit', 'ten-nb', 'm54-wallet', 'adjustment', 500, 'INR', 500, now())
            """)
        )
        conn.execute(
            text("""
                INSERT INTO allergies (id, tenant_id, learner_id, allergen, allergen_tags, severity,
                    created_at, updated_at)
                VALUES ('m54-allergy', 'ten-nb', :learner, :sealed, ARRAY['milk'], 'mild', now(), now())
            """),
            {"learner": learner, "sealed": sealed},
        )
        conn.execute(text("UPDATE menu_items SET allergen_tags = ARRAY['milk'] WHERE id = 'm54-ten-nb-item'"))
    instant = datetime(2026, 1, 5, 12, tzinfo=UTC)
    body = {
        "campusId": campus,
        "buyerKind": "learner",
        "buyerRefId": profile,
        "lines": [{"itemId": "m54-ten-nb-item", "quantity": 1, "unitPrice": 100}],
        "total": 100,
        "currency": "INR",
        "payment": "wallet",
        "at": instant.isoformat().replace("+00:00", "Z"),
        "clientId": str(uuid4()),
        "deviceId": "till-1",
        "overrideReason": None,
    }
    refused = client.post(API + "pos-sales", json=body)
    assert refused.status_code == 409
    assert refused.json()["error"]["details"][0]["path"] == "allergy_check"
    body["overrideReason"] = "Test override"
    response = client.post(API + "pos-sales", json=body)
    assert response.status_code == 201, response.text
    sale = response.json()
    assert sale["allergyOverride"]["reason"] == "Test override"
    assert client.get(API + "pos-sales?payment=wallet").json()["items"] == [sale]
    with canteen_db.begin() as conn:
        entry = conn.execute(
            text("SELECT amount, balance_after, at FROM wallet_entries WHERE id = :id"), {"id": sale["walletEntryId"]}
        ).one()
        assert entry == (-100, 400, instant)
        reason = conn.scalar(text("SELECT override_reason FROM pos_sales WHERE id = :id"), {"id": sale["id"]})
        assert reason.startswith("v1:") and "Test override" not in reason
        actions = set(conn.scalars(text("SELECT action FROM audit_events WHERE target_id = :id"), {"id": sale["id"]}))
        assert actions == {"m54.pos.sell", "m54.allergy.override"}
        conn.execute(
            text("""
                INSERT INTO spending_limits (id, tenant_id, wallet_id, set_by_guardian_person_id, daily_limit,
                    weekly_limit, currency, blocked_categories, updated_at)
                VALUES ('m54-limit', 'ten-nb', 'm54-wallet', 'guardian', 150, 200, 'INR', '{}', now())
            """)
        )
    assert client.post(API + "pos-sales", json=body).json() == sale
    assert client.post(API + "pos-sales", json={**body, "clientId": str(uuid4())}).status_code == 409
    with canteen_db.begin() as conn:
        conn.execute(text("UPDATE spending_limits SET daily_limit = 200, weekly_limit = 200 WHERE id = 'm54-limit'"))
    assert client.post(API + "pos-sales", json={**body, "clientId": str(uuid4())}).status_code == 201
    next_day = (instant + timedelta(days=1)).isoformat().replace("+00:00", "Z")
    weekly_sale = {**body, "clientId": str(uuid4()), "at": next_day}
    assert client.post(API + "pos-sales", json=weekly_sale).status_code == 409
    with canteen_db.begin() as conn:
        conn.execute(text("UPDATE spending_limits SET blocked_categories = ARRAY['canteen'] WHERE id = 'm54-limit'"))
    next_week = (instant + timedelta(days=7)).isoformat().replace("+00:00", "Z")
    blocked_sale = {**body, "clientId": str(uuid4()), "at": next_week}
    assert client.post(API + "pos-sales", json=blocked_sale).status_code == 409
    with canteen_db.begin() as conn:
        conn.execute(text("DELETE FROM spending_limits WHERE id = 'm54-limit'"))
    expensive = {
        **body,
        "clientId": str(uuid4()),
        "total": 301,
        "lines": [{"itemId": "m54-ten-nb-item", "quantity": 1, "unitPrice": 301}],
    }
    assert client.post(API + "pos-sales", json=expensive).status_code == 409
    plan_sale = {**body, "payment": "meal_plan", "clientId": str(uuid4())}
    assert client.post(API + "pos-sales", json=plan_sale).status_code == 409
    with canteen_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO meal_plans (id, tenant_id, learner_id, name, services, starts_on, ends_on,
                    price, currency, status)
                VALUES ('m54-plan', 'ten-nb', :learner, 'Lunch', ARRAY['lunch'], '2000-01-01', '2099-01-01',
                    1000, 'INR', 'active')
            """),
            {"learner": learner},
        )
    assert client.post(API + "pos-sales", json=plan_sale).status_code == 201
