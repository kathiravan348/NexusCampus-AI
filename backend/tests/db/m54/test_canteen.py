"""Canteen reads and tenant isolation."""

from collections.abc import Iterator
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m60 import (
    API,
    MANAGER,
    TEACHER,
    TENANT_A,
    TENANT_B,
    grant_role_permission,
    revoke_role_permission,
    tenant_ids,
)
from tests.fake_keycloak import FakeKeycloak


@pytest.fixture
def canteen_db(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        existing_keys = set(conn.scalars(text("SELECT key FROM idempotency_keys WHERE tenant_id = 'ten-nb'")))
        conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-nb'"))
        for tenant in (TENANT_A, TENANT_B):
            ids = tenant_ids(conn, tenant)
            conn.execute(
                text("""
                    INSERT INTO menu_items (id, tenant_id, name, category, price, currency,
                        allergen_tags, diet_tags, active, created_at, updated_at)
                    VALUES (:id, :tenant, 'Rice', 'main', 100, 'INR', '{}', '{}', true, now(), now())
                """),
                {"id": f"m54-{tenant}-item", "tenant": tenant},
            )
            conn.execute(
                text("""
                    INSERT INTO daily_menus (id, tenant_id, campus_id, date, service, published_at)
                    SELECT :id, tenant_id, id, current_date + 2, 'lunch', now()
                    FROM campuses WHERE tenant_id = :tenant ORDER BY id LIMIT 1
                """),
                {"id": f"m54-{tenant}-menu", "tenant": tenant},
            )
            conn.execute(
                text("""
                    INSERT INTO daily_menu_items (tenant_id, daily_menu_id, position, item_id)
                    VALUES (:tenant, :menu, 0, :item)
                """),
                {"tenant": tenant, "menu": f"m54-{tenant}-menu", "item": f"m54-{tenant}-item"},
            )
            assert ids["learner_rp"]
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            for table in ("pos_sale_lines", "pos_sales"):
                conn.execute(text(f"ALTER TABLE {table} DISABLE TRIGGER {table}_append_only"))
            for table in (
                "pos_sale_lines",
                "pos_sales",
                "pre_order_items",
                "pre_orders",
                "meal_plans",
                "demand_forecasts",
                "daily_menu_items",
                "daily_menus",
                "menu_items",
            ):
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
            for table in ("pos_sale_lines", "pos_sales"):
                conn.execute(text(f"ALTER TABLE {table} ENABLE TRIGGER {table}_append_only"))
            conn.execute(text("DELETE FROM allergies WHERE id LIKE 'm54-%'"))
            conn.execute(text("DELETE FROM guardian_relationships WHERE id = 'm54-test-relationship'"))
            conn.execute(text("DELETE FROM spending_limits WHERE wallet_id = 'm54-wallet'"))
            conn.execute(text("ALTER TABLE wallet_entries DISABLE TRIGGER wallet_entries_append_only"))
            conn.execute(text("DELETE FROM wallet_entries WHERE wallet_id = 'm54-wallet'"))
            conn.execute(text("ALTER TABLE wallet_entries ENABLE TRIGGER wallet_entries_append_only"))
            conn.execute(text("DELETE FROM wallets WHERE id = 'm54-wallet'"))
            conn.execute(text("DELETE FROM learners WHERE id LIKE 'm60-lrn-%'"))
            keys = set(conn.scalars(text("SELECT key FROM idempotency_keys WHERE tenant_id = 'ten-nb'")))
            for key in keys - existing_keys:
                conn.execute(
                    text("DELETE FROM idempotency_keys WHERE tenant_id = 'ten-nb' AND key = :key"), {"key": key}
                )
            conn.execute(text("UPDATE tenants SET region = 'us' WHERE id = 'ten-nb'"))
        engine.dispose()


def test_reads(client: TestClient, kc: FakeKeycloak, canteen_db: Engine) -> None:
    sign_in(client, kc, **MANAGER)
    for path, query in (
        ("menu-items", "category=unknown"),
        ("daily-menus", "service=unknown"),
        ("meal-plans", "status=unknown"),
        ("pre-orders", "status=unknown"),
        ("pos-sales", "payment=unknown"),
        ("demand-forecasts", "decision=unknown"),
    ):
        response = client.get(API + path)
        assert response.status_code == 200, response.text
        assert client.get(API + path + "?" + query).status_code == 422
    assert client.get(API + "menu-items?active=true").json()["total"] == 1
    menu = client.get(API + "daily-menus/m54-ten-nb-menu")
    assert menu.json()["itemIds"] == ["m54-ten-nb-item"]
    assert client.get(API + "daily-menus/m54-ten-rv-menu").status_code == 404
    with canteen_db.begin() as conn:
        revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m54.menu.read")
    try:
        sign_in(client, kc, **TEACHER)
        assert client.get(API + "menu-items").status_code == 403
    finally:
        with canteen_db.begin() as conn:
            grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m54.menu.read")


def test_entitlement(client: TestClient, kc: FakeKeycloak, canteen_db: Engine) -> None:
    with canteen_db.begin() as conn:
        conn.execute(text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-nb' AND module_id = 'M54'"))
    try:
        sign_in(client, kc, **MANAGER)
        response = client.get(API + "menu-items")
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "module_disabled"
    finally:
        with canteen_db.begin() as conn:
            conn.execute(
                text("UPDATE entitlements SET enabled = true WHERE tenant_id = 'ten-nb' AND module_id = 'M54'")
            )


def test_grants_and_constraints(canteen_db: Engine, test_db: DbUrls) -> None:
    app = create_engine(test_db.app_url)
    try:
        with app.connect() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', false)"))
            conn.commit()
            assert conn.scalar(text("SELECT count(*) FROM menu_items")) == 1
            conn.rollback()
            for statement in (
                "UPDATE pos_sales SET total = 0",
                "UPDATE pos_sale_lines SET quantity = 1",
                "DELETE FROM pos_sales",
                "DELETE FROM pos_sale_lines",
                "TRUNCATE pos_sales",
                "TRUNCATE pos_sale_lines",
                "DELETE FROM menu_items",
                "DELETE FROM daily_menus",
                "DELETE FROM daily_menu_items",
                "DELETE FROM meal_plans",
                "DELETE FROM pre_orders",
                "DELETE FROM pre_order_items",
                "DELETE FROM demand_forecasts",
                "INSERT INTO demand_forecasts (id) VALUES ('invalid')",
            ):
                with pytest.raises(ProgrammingError), conn.begin():
                    conn.execute(text(statement))
    finally:
        app.dispose()
    for change in (
        "name = ' '",
        "name = repeat('a', 121)",
        "category = 'other'",
        "price = -1",
        "currency = 'inr'",
        "allergen_tags = ARRAY['eggs','eggs']",
        "allergen_tags = ARRAY['unknown']",
        "diet_tags = ARRAY['vegan','vegan']",
        "diet_tags = ARRAY['unknown']",
        "updated_at = created_at - interval '1 day'",
    ):
        with pytest.raises(IntegrityError), canteen_db.begin() as conn:
            conn.execute(text(f"UPDATE menu_items SET {change}"))  # noqa: S608
    with pytest.raises(IntegrityError), canteen_db.begin() as conn:
        conn.execute(text("UPDATE daily_menu_items SET item_id = 'm54-ten-rv-item' WHERE tenant_id = 'ten-nb'"))


def test_plan_order_and_forecast_checks(canteen_db: Engine) -> None:
    with canteen_db.begin() as conn:
        learner = conn.scalar(text("SELECT id FROM learners WHERE tenant_id = 'ten-nb' ORDER BY id LIMIT 1"))
        staff = conn.scalar(text("SELECT id FROM role_profiles WHERE tenant_id = 'ten-nb' AND kind = 'staff' LIMIT 1"))
        conn.execute(
            text("""
                INSERT INTO meal_plans (id, tenant_id, learner_id, name, services, starts_on, ends_on,
                    price, currency, status)
                VALUES ('m54-plan', 'ten-nb', :learner, 'Lunch', ARRAY['lunch'], '2000-01-01', '2099-01-01',
                    1000, 'INR', 'active')
            """),
            {"learner": learner},
        )
        conn.execute(
            text("""
                INSERT INTO pre_orders (id, tenant_id, learner_id, daily_menu_id, status, placed_by_person_id,
                    created_at, updated_at)
                VALUES ('m54-order', 'ten-nb', :learner, 'm54-ten-nb-menu', 'placed', 'person', now(), now())
            """),
            {"learner": learner},
        )
        conn.execute(
            text("""
                INSERT INTO pre_order_items (tenant_id, pre_order_id, position, item_id)
                VALUES ('ten-nb', 'm54-order', 0, 'm54-ten-nb-item')
            """)
        )
        conn.execute(
            text("""
                INSERT INTO demand_forecasts (id, tenant_id, daily_menu_id, lines, expected_waste_portions,
                    reasons, decision, decided_by_staff_profile_id, decided_at, created_at)
                VALUES ('m54-forecast', 'ten-nb', 'm54-ten-nb-menu',
                    jsonb_build_array(jsonb_build_object('itemId', 'm54-ten-nb-item', 'expectedPortions', 10)),
                    1, ARRAY['Sales'], 'accepted', :staff, now(), now())
            """),
            {"staff": staff},
        )
    for table, change in (
        ("daily_menus", "service = 'other'"),
        ("daily_menu_items", "position = 40"),
        ("meal_plans", "name = ' '"),
        ("meal_plans", "name = repeat('a', 81)"),
        ("meal_plans", "services = '{}'"),
        ("meal_plans", "services = ARRAY['lunch','lunch']"),
        ("meal_plans", "services = ARRAY['other']"),
        ("meal_plans", "ends_on = starts_on - 1"),
        ("meal_plans", "price = -1"),
        ("meal_plans", "currency = 'inr'"),
        ("meal_plans", "status = 'other'"),
        ("pre_orders", "status = 'other'"),
        ("pre_orders", "updated_at = created_at - interval '1 second'"),
        ("pre_order_items", "position = 10"),
        ("demand_forecasts", "lines = '{}'::jsonb"),
        ("demand_forecasts", "expected_waste_portions = -1"),
        ("demand_forecasts", "reasons = '{}'"),
        ("demand_forecasts", "reasons = ARRAY[' ']"),
        ("demand_forecasts", "reasons = ARRAY[repeat('a', 301)]"),
        ("demand_forecasts", "decision = 'other'"),
        ("demand_forecasts", "decision = 'pending'"),
        ("demand_forecasts", "decided_by_staff_profile_id = NULL"),
        ("demand_forecasts", "decided_at = NULL"),
        ("demand_forecasts", "decided_at = created_at - interval '1 second'"),
    ):
        with pytest.raises(IntegrityError), canteen_db.begin() as conn:
            conn.execute(text(f"UPDATE {table} SET {change}"))  # noqa: S608
    with pytest.raises(IntegrityError), canteen_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO daily_menu_items (tenant_id, daily_menu_id, position, item_id)
                VALUES ('ten-nb', 'm54-ten-nb-menu', 1, 'm54-ten-nb-item')
            """)
        )


def test_sale_checks(canteen_db: Engine) -> None:
    with canteen_db.begin() as conn:
        campus = conn.scalar(text("SELECT campus_id FROM daily_menus WHERE id = 'm54-ten-nb-menu'"))
        staff = conn.scalar(text("SELECT id FROM role_profiles WHERE tenant_id = 'ten-nb' AND kind = 'staff' LIMIT 1"))
    insert = text("""
        INSERT INTO pos_sales (id, tenant_id, campus_id, buyer_kind, buyer_ref_id, total, currency, payment,
            wallet_entry_id, override_reason, override_by_staff_profile_id, at, client_id, device_id,
            recorded_by_staff_profile_id)
        VALUES (:id, 'ten-nb', :campus, :kind, :buyer, :total, :currency, :payment,
            NULL, :reason, :override_staff, now(), :client, 'till', :staff)
    """)
    valid = {
        "id": "m54-original",
        "campus": campus,
        "kind": "guest",
        "buyer": None,
        "total": 100,
        "currency": "INR",
        "payment": "cash",
        "reason": None,
        "override_staff": None,
        "client": uuid4(),
        "staff": staff,
    }
    with canteen_db.begin() as conn:
        conn.execute(insert, valid)
    for change in (
        {"kind": "other"},
        {"kind": "staff"},
        {"buyer": staff},
        {"total": -1},
        {"currency": "inr"},
        {"payment": "other"},
        {"payment": "wallet"},
        {"override_staff": staff},
        {"reason": "plaintext", "override_staff": staff},
        {"client": valid["client"]},
    ):
        with pytest.raises(IntegrityError), canteen_db.begin() as conn:
            conn.execute(insert, {**valid, "id": "m54-invalid", "client": uuid4(), **change})
    for position, quantity, price in ((20, 1, 100), (0, 0, 100), (0, 21, 100), (0, 1, -1)):
        with pytest.raises(IntegrityError), canteen_db.begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO pos_sale_lines (tenant_id, pos_sale_id, position, item_id, quantity, unit_price)
                    VALUES ('ten-nb', 'm54-original', :position, 'm54-ten-nb-item', :quantity, :price)
                """),
                {"position": position, "quantity": quantity, "price": price},
            )
