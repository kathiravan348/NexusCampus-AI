"""Canteen menu writes and replay."""

import asyncio
from typing import cast
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.core.vault import key_name
from tests.db.auth_fixtures import sign_in
from tests.db.m54.test_canteen import canteen_db as canteen_db
from tests.db.m60 import API, GUARDIAN, MANAGER
from tests.db.m60.test_visitor_writes import _post
from tests.fake_keycloak import FakeKeycloak


def test_menu_writes(client: TestClient, kc: FakeKeycloak, canteen_db: Engine) -> None:
    sign_in(client, kc, **MANAGER)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    body = {
        "name": "Fruit",
        "category": "snack",
        "price": 100,
        "currency": "INR",
        "allergenTags": [],
        "dietTags": ["vegan"],
        "active": True,
    }
    assert client.post(API + "menu-items", json=body).status_code == 422
    headers = {"Idempotency-Key": str(uuid4())}
    response = client.post(API + "menu-items", json=body, headers=headers)
    assert response.status_code == 201, response.text
    assert client.post(API + "menu-items", json=body, headers=headers).json() == response.json()
    item = response.json()["id"]
    updated = client.patch(
        API + f"menu-items/{item}", json={**body, "active": False}, headers={"Idempotency-Key": str(uuid4())}
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["active"] is False
    with canteen_db.begin() as conn:
        campus = conn.scalar(text("SELECT campus_id FROM daily_menus WHERE id = 'm54-ten-nb-menu'"))
    _post(
        client,
        "daily-menus",
        {"campusId": campus, "date": "2099-01-01", "service": "lunch", "itemIds": [item]},
        409,
    )
    assert (
        client.patch(
            API + "menu-items/m54-ten-rv-item", json=body, headers={"Idempotency-Key": str(uuid4())}
        ).status_code
        == 404
    )


def test_menu_plan_order_and_forecast(client: TestClient, kc: FakeKeycloak, canteen_db: Engine) -> None:
    with canteen_db.begin() as conn:
        campus = conn.scalar(text("SELECT campus_id FROM daily_menus WHERE id = 'm54-ten-nb-menu'"))
        learner = conn.scalar(text("SELECT id FROM learners WHERE tenant_id = 'ten-nb' ORDER BY id LIMIT 1"))
        conn.execute(
            text("""
                INSERT INTO guardian_relationships (id, tenant_id, guardian_person_id, learner_person_id,
                    kind, parental_responsibility, lives_with_learner, contact_priority, pickup_right, effective_from)
                SELECT 'm54-test-relationship', l.tenant_id, u.person_id, l.person_id, 'parent', true, true, 1,
                    'not_allowed', '2000-01-01'
                FROM learners l JOIN users u ON u.tenant_id = l.tenant_id AND u.email = :email
                WHERE l.id = :learner
            """),
            {"email": GUARDIAN["email"], "learner": learner},
        )
        conn.execute(
            text("""
                INSERT INTO demand_forecasts (id, tenant_id, daily_menu_id, lines, expected_waste_portions,
                    reasons, decision, created_at)
                VALUES ('m54-forecast', 'ten-nb', 'm54-ten-nb-menu',
                    jsonb_build_array(jsonb_build_object('itemId', 'm54-ten-nb-item', 'expectedPortions', 10)),
                    1, ARRAY['Sales'], 'pending', now())
            """)
        )
    sign_in(client, kc, **MANAGER)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    menu = _post(
        client,
        "daily-menus",
        {"campusId": campus, "date": "2099-01-01", "service": "lunch", "itemIds": ["m54-ten-nb-item"]},
        201,
    ).json()
    menu_id = menu["id"]
    assert _post(client, f"daily-menus/{menu_id}/publish", {}, 200).json()["publishedAt"] is not None
    _post(client, f"daily-menus/{menu_id}/publish", {}, 409)
    plan = _post(
        client,
        "meal-plans",
        {
            "learnerId": learner,
            "name": "Lunch plan",
            "services": ["lunch"],
            "startsOn": "2000-01-01",
            "endsOn": "2099-01-01",
            "price": 1000,
            "currency": "INR",
        },
        201,
    ).json()
    response = client.patch(
        API + f"meal-plans/{plan['id']}",
        json={"status": "paused"},
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert response.status_code == 200, response.text
    path = "demand-forecasts/m54-forecast/decide"
    _post(client, path, {"decision": "edited", "lines": [{"itemId": "missing", "expectedPortions": 2}]}, 404)
    with canteen_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO menu_items (id, tenant_id, name, category, price, currency, allergen_tags,
                    diet_tags, active, created_at, updated_at)
                VALUES ('m54-outside-menu', 'ten-nb', 'Fruit', 'snack', 100, 'INR', '{}', '{}', true, now(), now())
            """)
        )
    _post(client, path, {"decision": "edited", "lines": [{"itemId": "m54-outside-menu", "expectedPortions": 2}]}, 409)
    decision = _post(
        client, path, {"decision": "edited", "lines": [{"itemId": "m54-ten-nb-item", "expectedPortions": 2}]}, 200
    ).json()
    assert decision["aiGenerated"] is True
    assert decision["lines"][0]["expectedPortions"] == 2
    _post(client, path, {"decision": "accepted"}, 409)
    sign_in(client, kc, **GUARDIAN)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    assert client.get(API + "meal-plans").json()["items"][0]["id"] == plan["id"]
    body = {"learnerId": learner, "dailyMenuId": menu_id, "itemIds": ["m54-ten-nb-item", "m54-ten-nb-item"]}
    order = _post(client, "pre-orders", body, 201).json()
    assert order["status"] == "placed"
    assert order["itemIds"] == body["itemIds"]
    assert client.get(API + "pre-orders").json()["items"][0]["id"] == order["id"]
    assert _post(client, f"pre-orders/{order['id']}/cancel", {}, 200).json()["status"] == "cancelled"
    _post(client, f"pre-orders/{order['id']}/cancel", {}, 409)
    _post(client, "pre-orders", {**body, "learnerId": "missing"}, 404)
    _post(client, "menu-items", {}, 403)
    cipher: FieldCipher = cast(FastAPI, client.app).state.field_cipher
    sealed = asyncio.run(cipher.encrypt(key_name("ten-nb", "field_health"), "allergies.allergen", "Test milk"))
    with canteen_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO allergies (id, tenant_id, learner_id, allergen, allergen_tags, severity,
                    created_at, updated_at)
                VALUES ('m54-allergy', 'ten-nb', :learner, :sealed, ARRAY['milk'], 'mild', now(), now())
            """),
            {"learner": learner, "sealed": sealed},
        )
        conn.execute(text("UPDATE menu_items SET allergen_tags = ARRAY['milk'] WHERE id = 'm54-ten-nb-item'"))
    refused = _post(client, "pre-orders", body, 201).json()
    assert refused["status"] == "refused_allergy"
    _post(client, f"pre-orders/{refused['id']}/cancel", {}, 409)
    with canteen_db.begin() as conn:
        conn.execute(text("UPDATE daily_menus SET date = '2000-01-01' WHERE id = :id"), {"id": menu_id})
    _post(client, "pre-orders", body, 409)
