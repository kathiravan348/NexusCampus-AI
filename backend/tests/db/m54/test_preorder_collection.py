"""Pre-order collection at the till and the shared guardian spending limits."""

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Any, cast
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.core.vault import key_name
from tests.db.auth_fixtures import sign_in
from tests.db.m54.test_canteen import canteen_db as canteen_db
from tests.db.m60 import API, MANAGER, TENANT_A, tenant_ids
from tests.fake_keycloak import FakeKeycloak

INSTANT = datetime(2026, 1, 7, 12, tzinfo=UTC)


class Till:
    """One learner buyer at the ten-nb canteen till."""

    def __init__(self, client: TestClient, kc: FakeKeycloak, db: Engine) -> None:
        self.client, self.db = client, db
        sign_in(client, kc, **MANAGER)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        with db.begin() as conn:
            self.campus = conn.scalar(text("SELECT campus_id FROM daily_menus WHERE id = 'm54-ten-nb-menu'"))
            ids = tenant_ids(conn, TENANT_A)
            self.learner = ids["learner"]
            self.profile = conn.scalar(
                text("SELECT role_profile_id FROM learners WHERE id = :id"), {"id": self.learner}
            )
            self.other_learner = "m60-lrn-m54-other"
            conn.execute(
                text("""
                    INSERT INTO learners (id, tenant_id, institution_id, person_id, role_profile_id,
                        learner_number, admission_date, status, retention_state)
                    SELECT :id, tenant_id, institution_id, person_id, id, :id, '2026-01-01', 'enrolled', 'active'
                    FROM role_profiles WHERE tenant_id = 'ten-nb' AND kind = 'learner'
                        AND person_id NOT IN (SELECT person_id FROM learners) ORDER BY id LIMIT 1
                """),
                {"id": self.other_learner},
            )
            conn.execute(
                text("""
                    INSERT INTO wallets (id, tenant_id, holder_kind, holder_ref_id, currency, status, updated_at)
                    VALUES ('m54-wallet', 'ten-nb', 'learner', :profile, 'INR', 'active', now())
                """),
                {"profile": self.profile},
            )
            conn.execute(
                text("""
                    INSERT INTO wallet_entries (id, tenant_id, wallet_id, kind, amount, currency, balance_after, at)
                    VALUES ('m54-credit', 'ten-nb', 'm54-wallet', 'adjustment', 5000, 'INR', 5000, :at)
                """),
                {"at": INSTANT - timedelta(days=30)},
            )

    def order(self, learner: str | None = None, status: str = "placed", tenant: str = "ten-nb") -> str:
        order_id = f"m54-order-{uuid4()}"
        with self.db.begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO pre_orders (id, tenant_id, learner_id, daily_menu_id, status, placed_by_person_id,
                        created_at, updated_at)
                    SELECT :id, tenant_id, id, :menu, :status, person_id, now(), now()
                    FROM learners WHERE tenant_id = :tenant AND (:learner = '' OR id = :learner) ORDER BY id LIMIT 1
                """),
                {
                    "id": order_id,
                    "tenant": tenant,
                    "menu": f"m54-{tenant}-menu",
                    "status": status,
                    "learner": learner or (self.learner if tenant == "ten-nb" else ""),
                },
            )
        assert self.status(order_id) == status
        return order_id

    def body(self, **changes: Any) -> dict[str, Any]:
        return {
            "campusId": self.campus,
            "buyerKind": "learner",
            "buyerRefId": self.profile,
            "lines": [{"itemId": "m54-ten-nb-item", "quantity": 1, "unitPrice": 100}],
            "total": 100,
            "currency": "INR",
            "payment": "cash",
            "at": INSTANT.isoformat().replace("+00:00", "Z"),
            "clientId": str(uuid4()),
            "deviceId": "till-1",
            "overrideReason": None,
            **changes,
        }

    def sell(self, status: int, **changes: Any) -> dict[str, Any]:
        response = self.client.post(API + "pos-sales", json=self.body(**changes))
        assert response.status_code == status, response.text
        return cast(dict[str, Any], response.json())

    def refuse(self, status: int, **changes: Any) -> list[dict[str, str]]:
        """A refused sale writes no sale and no wallet entry."""
        before = self.counts()
        error = self.sell(status, **changes)["error"]
        assert self.counts() == before
        return cast(list[dict[str, str]], error.get("details") or [])

    def counts(self) -> tuple[int, int]:
        with self.db.connect() as conn:
            return (
                conn.execute(text("SELECT count(*) FROM pos_sales")).scalar_one(),
                conn.execute(text("SELECT count(*) FROM wallet_entries WHERE wallet_id = 'm54-wallet'")).scalar_one(),
            )

    def status(self, order_id: str) -> str | None:
        with self.db.connect() as conn:
            row = conn.scalar(text("SELECT status FROM pre_orders WHERE id = :id"), {"id": order_id})
        return cast("str | None", row)

    def limit(self, daily: int | None, weekly: int | None, blocked: bool = False) -> None:
        with self.db.begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO spending_limits (id, tenant_id, wallet_id, set_by_guardian_person_id,
                        daily_limit, weekly_limit, currency, blocked_categories, updated_at)
                    VALUES ('m54-limit', 'ten-nb', 'm54-wallet', 'guardian', :daily, :weekly, 'INR', :blocked, now())
                    ON CONFLICT (tenant_id, wallet_id) DO UPDATE SET daily_limit = excluded.daily_limit,
                        weekly_limit = excluded.weekly_limit, blocked_categories = excluded.blocked_categories
                """),
                {"daily": daily, "weekly": weekly, "blocked": ["canteen"] if blocked else []},
            )


@pytest.fixture
def till(client: TestClient, kc: FakeKeycloak, canteen_db: Engine) -> Till:
    return Till(client, kc, canteen_db)


def test_collects_once(till: Till) -> None:
    order = till.order()
    body = till.body(preOrderId=order)
    first = till.client.post(API + "pos-sales", json=body)
    assert first.status_code == 201, first.text
    assert "preOrderId" not in first.json()
    assert till.status(order) == "collected"
    with till.db.connect() as conn:
        rows = conn.execute(
            text("""
                SELECT target_type, action, changes::text FROM audit_events
                WHERE target_id IN (:sale, :order) ORDER BY target_type
            """),
            {"sale": first.json()["id"], "order": order},
        ).all()
        updated = conn.scalar(text("SELECT updated_at FROM pre_orders WHERE id = :id"), {"id": order})
    assert [(row[0], row[1]) for row in rows] == [("posSale", "m54.pos.sell"), ("preOrder", "m54.pos.sell")]
    assert "status" in rows[1][2] and "updatedAt" in rows[1][2]
    assert "Rice" not in str(rows) and till.learner not in str(rows)

    replay = till.client.post(API + "pos-sales", json=body)
    assert (replay.status_code, replay.json()) == (200, first.json())
    with till.db.connect() as conn:
        assert conn.scalar(text("SELECT updated_at FROM pre_orders WHERE id = :id"), {"id": order}) == updated
    till.refuse(409, preOrderId=order)


def test_refuses_orders_that_are_not_the_buyers(till: Till) -> None:
    till.refuse(409, preOrderId=till.order(status="cancelled"))
    till.refuse(409, preOrderId=till.order(status="refused_allergy"))
    other = till.order(learner=till.other_learner)
    till.refuse(404, preOrderId=other)
    foreign = till.order(tenant="ten-rv")
    till.refuse(404, preOrderId=foreign)
    till.refuse(404, preOrderId="missing")
    assert (till.status(other), till.status(foreign)) == ("placed", "placed")
    with till.db.connect() as conn:
        staff = conn.scalar(text("SELECT id FROM role_profiles WHERE tenant_id = 'ten-nb' AND kind = 'staff' LIMIT 1"))
    details = till.refuse(422, preOrderId=till.order(), buyerKind="staff", buyerRefId=staff)
    assert [row["path"] for row in details] == ["preOrderId"]
    till.refuse(422, preOrderId=till.order(), buyerKind="guest", buyerRefId=None)
    till.sell(201)
    till.sell(201, preOrderId=None)


def test_refuses_an_order_for_another_campus(till: Till) -> None:
    order = till.order()
    with till.db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO campuses
                SELECT (jsonb_populate_record(c, '{"id": "m54-campus", "name": "Test campus", "code": "M54TEST"}')).*
                FROM campuses c WHERE id = :campus
            """),
            {"campus": till.campus},
        )
    try:
        till.refuse(409, preOrderId=order, campusId="m54-campus")
        assert till.status(order) == "placed"
    finally:
        with till.db.begin() as conn:
            conn.execute(text("DELETE FROM campuses WHERE id = 'm54-campus'"))


def test_allergy_check_is_never_skipped(till: Till) -> None:
    cipher: FieldCipher = cast(FastAPI, till.client.app).state.field_cipher
    sealed = asyncio.run(cipher.encrypt(key_name("ten-nb", "field_health"), "allergies.allergen", "Test milk"))
    order = till.order()
    with till.db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO allergies (id, tenant_id, learner_id, allergen, allergen_tags, severity,
                    created_at, updated_at)
                VALUES ('m54-allergy', 'ten-nb', :learner, :sealed, ARRAY['milk'], 'mild', now(), now())
            """),
            {"learner": till.learner, "sealed": sealed},
        )
        conn.execute(text("UPDATE menu_items SET allergen_tags = ARRAY['milk'] WHERE id = 'm54-ten-nb-item'"))
    details = till.refuse(409, preOrderId=order)
    assert [row["path"] for row in details] == ["allergy_check"]
    assert till.status(order) == "placed"
    till.sell(201, preOrderId=order, overrideReason="Test override")
    assert till.status(order) == "collected"


def test_spending_limits(till: Till) -> None:
    order = till.order()

    def rejected(reason: str) -> None:
        details = till.refuse(409, payment="wallet", preOrderId=order)
        assert details == [{"path": "spending_limit", "message": reason}]
        assert till.status(order) == "placed"

    till.sell(201, payment="wallet")
    till.limit(150, None)
    rejected("daily")
    till.limit(None, 150)
    rejected("weekly")
    till.limit(None, None, blocked=True)
    rejected("blocked")
    till.limit(150, None)
    with till.db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO wallet_entries (id, tenant_id, wallet_id, kind, amount, currency, balance_after, at)
                VALUES ('m54-refund', 'ten-nb', 'm54-wallet', 'refund', 100, 'INR', 5000, :at)
            """),
            {"at": INSTANT},
        )
    till.sell(201, payment="wallet", preOrderId=order)
    assert till.status(order) == "collected"


def test_low_balance_leaves_the_order_placed(till: Till) -> None:
    order = till.order()
    lines = [{"itemId": "m54-ten-nb-item", "quantity": 1, "unitPrice": 5001}]
    till.refuse(409, payment="wallet", preOrderId=order, lines=lines, total=5001)
    assert till.status(order) == "placed"
