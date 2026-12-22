"""Guardian spending limits on both store purchase routes."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m55.test_shop import shop_db as shop_db
from tests.db.m60 import API, MANAGER, tenant_ids
from tests.fake_keycloak import FakeKeycloak


def test_spending_limits(client: TestClient, kc: FakeKeycloak, shop_db: Engine) -> None:
    sign_in(client, kc, **MANAGER)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    with shop_db.begin() as conn:
        ids = tenant_ids(conn, "ten-nb")
        zone = conn.execute(
            text("SELECT time_zone FROM institutions WHERE tenant_id = 'ten-nb' ORDER BY id LIMIT 1")
        ).scalar_one()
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
    instant = datetime(2025, 1, 9, 0, 1, tzinfo=ZoneInfo(zone)).astimezone(UTC)
    body = {
        "campusId": ids["campus"],
        "kind": "sale",
        "returnsSaleId": None,
        "lines": [{"variantId": "m55-ten-nb-variant", "quantity": 2, "unitPrice": 100}],
        "total": 200,
        "currency": "INR",
        "payment": "wallet",
        "walletId": "m55-wallet",
        "at": instant.isoformat().replace("+00:00", "Z"),
        "deviceId": "till-1",
    }

    def sell(**changes: object) -> tuple[int, dict[str, object]]:
        response = client.post(API + "shop-sales", json={**body, "clientId": str(uuid4()), **changes})
        return response.status_code, response.json()

    def counts() -> tuple[int, int, int]:
        with shop_db.connect() as conn:
            return (
                conn.execute(text("SELECT count(*) FROM shop_sales")).scalar_one(),
                conn.execute(text("SELECT count(*) FROM wallet_entries WHERE wallet_id = 'm55-wallet'")).scalar_one(),
                conn.execute(text("SELECT count(*) FROM shop_orders")).scalar_one(),
            )

    def limits(daily: int | None, weekly: int | None, blocked: bool = False) -> None:
        with shop_db.begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO spending_limits (id, tenant_id, wallet_id, set_by_guardian_person_id,
                        daily_limit, weekly_limit, currency, blocked_categories, updated_at)
                    VALUES ('m55-limit', 'ten-nb', 'm55-wallet', 'guardian-test',
                        :daily, :weekly, 'INR', :blocked, now())
                    ON CONFLICT (tenant_id, wallet_id) DO UPDATE SET daily_limit = excluded.daily_limit,
                        weekly_limit = excluded.weekly_limit, blocked_categories = excluded.blocked_categories
                """),
                {"daily": daily, "weekly": weekly, "blocked": ["store"] if blocked else []},
            )

    def rejected(reason: str) -> None:
        before = counts()
        status, payload = sell()
        assert status == 409, payload
        error = payload["error"]
        assert isinstance(error, dict)
        assert error["details"] == [{"path": "spending_limit", "message": reason}]
        assert counts() == before

    try:
        assert sell(at=(instant - timedelta(minutes=2)).isoformat().replace("+00:00", "Z"))[0] == 201
        limits(300, None)
        status, sale = sell()
        assert status == 201, sale
        rejected("daily")
        limits(None, 500)
        rejected("weekly")
        limits(None, None, blocked=True)
        rejected("blocked")
        status, refund = sell(
            kind="return",
            returnsSaleId=sale["id"],
            lines=[{"variantId": "m55-ten-nb-variant", "quantity": -2, "unitPrice": 100}],
            total=-200,
        )
        assert status == 201, refund
        limits(300, None)
        assert sell()[0] == 201
        limits(0, None)
        before = counts()
        order = client.post(
            API + "shop-orders",
            headers={"Idempotency-Key": str(uuid4())},
            json={
                "campusId": ids["campus"],
                "learnerId": ids["learner"],
                "lines": [{"variantId": "m55-ten-nb-variant", "quantity": 1}],
                "payment": "wallet",
                "providerReference": None,
            },
        )
        assert order.status_code == 409, order.text
        assert order.json()["error"]["details"] == [{"path": "spending_limit", "message": "daily"}]
        assert counts() == before
    finally:
        with shop_db.begin() as conn:
            conn.execute(text("DELETE FROM spending_limits WHERE id = 'm55-limit'"))
