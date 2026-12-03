"""Database fixtures for the M43 routes."""

from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import cast
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import Connection, Engine, Table, create_engine, delete, text

from nexus.modules.m13.models import Learner
from nexus.modules.m30.models import CourseSpace
from nexus.modules.m43 import service
from nexus.modules.m43.models import (
    Affiliate,
    AffiliateConversion,
    Coupon,
    CouponProduct,
    StoreOrder,
    StoreOrderLine,
    StoreProduct,
    StoreProductRef,
    StoreSubscription,
)
from tests.fake_keycloak import FakeKeycloak

TENANT = "ten-hm"
ADMIN = "usr-hm-weiling"
NOW = datetime(2026, 12, 4, 17, tzinfo=UTC)
BUYER = "buyer.private+m43@example.test"
PAYOUT = "payout.private+m43@example.test"


@dataclass(frozen=True)
class Site:
    client: TestClient
    owner: Engine
    app_db: Engine
    kc: FakeKeycloak

    def sign_in(self, user_id: str = ADMIN) -> None:
        self.client.cookies.clear()
        with self.owner.connect() as db:
            email, subject = db.execute(
                text("SELECT email, idp_subject FROM users WHERE id = :id"), {"id": user_id}
            ).one()
        redirect = self.client.get("/api/v1/auth/login", follow_redirects=False)
        query = parse_qs(urlparse(redirect.headers["location"]).query)
        self.kc.claims.update(
            sub=subject or f"m43-test-{user_id}",
            email=email,
            nonce=query["nonce"][0],
            email_verified=True,
            organization={TENANT: {"id": TENANT}},
        )
        result = self.client.get(
            "/api/v1/auth/callback", params={"state": query["state"][0], "code": "test-code"}, follow_redirects=False
        )
        assert result.status_code == 302, result.text

    def post(self, path: str, key: str | None = None, body: object = None) -> Response:
        csrf = self.client.cookies.get("nexus_csrf")
        assert csrf is not None
        headers = {"X-CSRF-Token": csrf}
        if key is not None:
            headers["Idempotency-Key"] = key
        return self.client.post(f"/api/v1/{path}", json=body, headers=headers)


def _seed_products(db: Connection) -> None:
    db.execute(
        text("""
            INSERT INTO course_spaces
                (id, tenant_id, institution_id, kind, code, title, staff_profile_ids,
                 class_group_ids, status, self_enrol)
            SELECT 'm43-space-' || tenant_id, tenant_id, institution_id, 'course', 'M43', 'Fictional course',
                   ARRAY[id], ARRAY[]::varchar[], 'published', false
            FROM (SELECT DISTINCT ON (tenant_id) * FROM role_profiles
                  WHERE tenant_id IN ('ten-hm', 'ten-rv') AND kind = 'staff' ORDER BY tenant_id, id) AS profiles
        """)
    )
    db.execute(
        text("""
            INSERT INTO store_products
                (id, tenant_id, institution_id, kind, slug, title, description, copy_source, price, currency,
                 status, published_by_staff_profile_id, created_at, updated_at, billing_interval, trial_days)
            SELECT 'm43-' || suffix, tenant_id, institution_id, product_kind, 'm43-' || suffix,
                   'Fictional product', 'Fictional copy', 'ai_draft', 200, currency, product_status,
                   CASE WHEN product_status = 'published' THEN id END, :now - INTERVAL '1 day',
                   :now - INTERVAL '1 day', CASE WHEN product_kind = 'subscription' THEN 'month' END,
                   CASE WHEN product_kind = 'subscription' THEN 0 END
            FROM (SELECT DISTINCT ON (tenant_id) * FROM role_profiles
                  WHERE tenant_id IN ('ten-hm', 'ten-rv') AND kind = 'staff' ORDER BY tenant_id, id) AS profiles
            JOIN (VALUES ('a', 'ten-hm', 'course', 'draft', 'SGD'),
                         ('b', 'ten-hm', 'course', 'published', 'SGD'),
                         ('bundle', 'ten-hm', 'bundle', 'draft', 'SGD'),
                         ('wrong-currency', 'ten-hm', 'bundle', 'draft', 'USD'),
                         ('wrong-tenant', 'ten-hm', 'bundle', 'draft', 'SGD'),
                         ('foreign-course', 'ten-hm', 'course', 'draft', 'SGD'),
                         ('subscription', 'ten-hm', 'subscription', 'published', 'SGD'),
                         ('foreign', 'ten-rv', 'course', 'published', 'SGD')
            ) AS rows(suffix, tenant, product_kind, product_status, currency) ON tenant_id = tenant
        """),
        {"now": NOW},
    )
    db.execute(
        text("""
            INSERT INTO store_product_refs (tenant_id, product_id, position, ref_id)
            SELECT tenant_id, id, 1, CASE id
                WHEN 'm43-bundle' THEN 'm43-b'
                WHEN 'm43-wrong-currency' THEN 'm43-b'
                WHEN 'm43-wrong-tenant' THEN 'm43-foreign'
                WHEN 'm43-foreign-course' THEN 'm43-space-ten-rv'
                ELSE 'm43-space-' || tenant_id
            END FROM store_products WHERE id LIKE 'm43-%'
        """)
    )
    db.execute(text("INSERT INTO store_product_refs VALUES ('ten-hm', 'm43-bundle', 2, 'm43-a')"))


def _seed_sales(db: Connection) -> None:
    db.execute(
        text("""
            INSERT INTO coupons (id, tenant_id, code, kind, percent_bps, valid_from, valid_until,
                                 max_redemptions, redemptions, active)
            VALUES ('m43-coupon', 'ten-hm', 'M43-OFF', 'percent', 1000, :now - INTERVAL '1 day', NULL, 5, 1, true),
                   ('m43-expired', 'ten-hm', 'M43-OLD', 'percent', 1000, :now - INTERVAL '1 day', :now, NULL, 0, false),
                   ('m43-used', 'ten-hm', 'M43-USED', 'percent', 1000, :now - INTERVAL '1 day', NULL, 1, 1, false)
        """),
        {"now": NOW},
    )
    db.execute(
        text("""
            INSERT INTO coupon_products VALUES
                ('ten-hm', 'm43-coupon', 2, 'm43-a'), ('ten-hm', 'm43-coupon', 1, 'm43-b')
        """)
    )
    db.execute(
        text("""
            INSERT INTO affiliates VALUES
                ('m43-affiliate', 'ten-hm', 'Fictional affiliate', 'M43-REF', 500, :payout, 'active')
        """),
        {"payout": PAYOUT},
    )
    db.execute(
        text("""
            INSERT INTO store_orders
                (id, tenant_id, buyer_email, coupon_id, subtotal, discount_total, tax_total, total, currency,
                 status, provider, gateway_reference, affiliate_id, paid_at, created_at)
            SELECT 'm43-' || suffix, tenant, :buyer, CASE WHEN tenant = 'ten-hm' THEN 'm43-coupon' END,
                   500, 20, 10, 490, 'SGD', order_status, provider, 'payment-reference',
                   CASE WHEN suffix = 'paid' THEN 'm43-affiliate' END,
                   CASE WHEN order_status <> 'pending' THEN :now END, :now
            FROM (VALUES ('paid', 'ten-hm', 'paid', 'demo_card'), ('pending', 'ten-hm', 'pending', 'demo_card'),
                         ('fulfilled', 'ten-hm', 'fulfilled', 'demo_card'), ('provider', 'ten-hm', 'paid', 'stripe'),
                         ('foreign-order', 'ten-rv', 'paid', 'demo_card')
            ) AS rows(suffix, tenant, order_status, provider)
        """),
        {"buyer": BUYER, "now": NOW},
    )
    db.execute(
        text("""
            INSERT INTO store_order_lines
            SELECT tenant_id, id, position, CASE WHEN tenant_id = 'ten-rv' THEN 'm43-foreign'
                       WHEN position = 1 THEN 'm43-b' ELSE 'm43-a' END, price, quantity, discount
            FROM store_orders CROSS JOIN
                (VALUES (2, 100, 1, 0), (1, 200, 2, 20)) AS rows(position, price, quantity, discount)
            WHERE id LIKE 'm43-%'
        """)
    )
    db.execute(
        text("""
            INSERT INTO affiliate_conversions VALUES
                ('m43-conversion', 'ten-hm', 'm43-affiliate', 'm43-paid', 24, 'SGD', 'approved')
        """)
    )
    db.execute(
        text("""
            INSERT INTO learners (id, tenant_id, institution_id, person_id, role_profile_id,
                                  learner_number, admission_date, status, retention_state)
            SELECT 'm43-learner', tenant_id, institution_id, person_id, id,
                   'M43', DATE '2025-01-01', 'enrolled', 'active'
            FROM role_profiles WHERE tenant_id = 'ten-hm' AND kind = 'learner' ORDER BY id LIMIT 1
        """)
    )
    db.execute(
        text("""
            INSERT INTO store_subscriptions VALUES
                ('m43-sub', 'ten-hm', 'm43-subscription', 'm43-learner', 'active', :now,
                 :now + INTERVAL '1 month', false, 'demo_card', NULL)
        """),
        {"now": NOW},
    )


@pytest.fixture
def site(
    client: TestClient, kc: FakeKeycloak, request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch
) -> Iterator[Site]:
    urls = request.getfixturevalue("test_db")
    owner = create_engine(urls.owner_url, hide_parameters=True)
    app_db = create_engine(urls.app_url, hide_parameters=True)
    monkeypatch.setattr(service, "now", lambda: NOW)
    with owner.begin() as db:
        region = db.execute(text("SELECT region FROM tenants WHERE id = 'ten-hm'")).scalar_one()
        subjects = list(db.execute(text("SELECT id, idp_subject FROM users WHERE tenant_id = 'ten-hm'")))
        db.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-hm'"))
        _seed_products(db)
        _seed_sales(db)
    try:
        context = Site(client, owner, app_db, kc)
        context.sign_in()
        yield context
    finally:
        with owner.begin() as db:
            for model, field in (
                (AffiliateConversion, "id"),
                (StoreSubscription, "id"),
                (StoreOrderLine, "order_id"),
                (StoreOrder, "id"),
                (CouponProduct, "coupon_id"),
                (Coupon, "id"),
                (Affiliate, "id"),
                (StoreProductRef, "product_id"),
                (StoreProduct, "id"),
                (CourseSpace, "id"),
                (Learner, "id"),
            ):
                table = cast(Table, model.__table__)
                db.execute(delete(table).where(table.c[field].like("m43-%")))
            db.execute(text("UPDATE tenants SET region = :region WHERE id = 'ten-hm'"), {"region": region})
            for user_id, subject in subjects:
                db.execute(
                    text("UPDATE users SET idp_subject = :subject WHERE id = :id"), {"id": user_id, "subject": subject}
                )
        owner.dispose()
        app_db.dispose()
