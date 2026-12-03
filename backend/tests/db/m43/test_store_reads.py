"""M43 read shapes, tenant boundaries and migration parity."""

from typing import cast

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import CheckConstraint, Table, UniqueConstraint, func, inspect, select, text
from sqlalchemy.exc import IntegrityError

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
from nexus.modules.m43.service import MANAGE, ORDER_READ, STORE_READ
from tests.db.m43 import BUYER, PAYOUT, Site
from tests.db.m43 import site as site

ROUTES = (
    ("store-products", STORE_READ),
    ("store-products/m43-a", STORE_READ),
    ("coupons", STORE_READ),
    ("store-orders", ORDER_READ),
    ("store-orders/m43-paid", ORDER_READ),
    ("store-subscriptions", ORDER_READ),
    ("affiliates", MANAGE),
    ("affiliate-conversions", MANAGE),
)


def test_reads_require_authentication(client: TestClient) -> None:
    for path, _ in ROUTES:
        assert client.get(f"/api/v1/{path}").status_code == 401


def test_read_permissions(site: Site) -> None:
    for permission in (STORE_READ, ORDER_READ, MANAGE):
        with site.owner.begin() as db:
            removed = (
                db.execute(
                    text("""
                        DELETE FROM role_permissions WHERE tenant_id = 'ten-hm' AND permission_code = :permission
                        RETURNING role_id, tenant_id, permission_code
                    """),
                    {"permission": permission},
                )
                .mappings()
                .all()
            )
        assert removed
        try:
            for path, required in ROUTES:
                response = site.client.get(f"/api/v1/{path}")
                assert response.status_code == (403 if required == permission else 200), response.text
        finally:
            with site.owner.begin() as db:
                db.execute(
                    text("""
                        INSERT INTO role_permissions (role_id, tenant_id, permission_code)
                        VALUES (:role_id, :tenant_id, :permission_code)
                    """),
                    [dict(row) for row in removed],
                )


def test_paging_and_frozen_shapes(site: Site) -> None:
    first = site.client.get("/api/v1/store-products", params={"pageSize": 1})
    second = site.client.get("/api/v1/store-products", params={"pageSize": 1, "page": 2})
    assert first.status_code == second.status_code == 200
    assert first.json()["total"] == 7
    product = first.json()["items"][0]
    assert product == site.client.get("/api/v1/store-products/m43-a").json()
    assert product == {
        "id": "m43-a",
        "tenantId": "ten-hm",
        "institutionId": product["institutionId"],
        "kind": "course",
        "refIds": ["m43-space-ten-hm"],
        "slug": "m43-a",
        "title": "Fictional product",
        "description": "Fictional copy",
        "copySource": "ai_draft",
        "price": 200,
        "currency": "SGD",
        "compareAtPrice": None,
        "billingInterval": None,
        "trialDays": None,
        "status": "draft",
        "publishedByStaffProfileId": None,
        "createdAt": "2026-12-03T17:00:00Z",
        "updatedAt": "2026-12-03T17:00:00Z",
    }
    assert second.json()["items"][0]["id"] == "m43-b"
    assert site.client.get("/api/v1/store-products/m43-bundle").json()["refIds"] == ["m43-b", "m43-a"]
    coupon = site.client.get("/api/v1/coupons").json()["items"][0]
    assert coupon == {
        "id": "m43-coupon",
        "tenantId": "ten-hm",
        "code": "M43-OFF",
        "kind": "percent",
        "percentBps": 1000,
        "amount": None,
        "currency": None,
        "productIds": ["m43-b", "m43-a"],
        "validFrom": "2026-12-03T17:00:00Z",
        "validUntil": None,
        "maxRedemptions": 5,
        "redemptions": 1,
        "active": True,
    }
    orders = site.client.get("/api/v1/store-orders").json()
    assert [row["id"] for row in orders["items"]] == ["m43-fulfilled", "m43-paid", "m43-pending", "m43-provider"]
    order = site.client.get("/api/v1/store-orders/m43-paid").json()
    assert order == orders["items"][1]
    assert order == {
        "id": "m43-paid",
        "tenantId": "ten-hm",
        "buyerEmail": BUYER,
        "buyerProfileId": None,
        "learnerProfileId": None,
        "couponId": "m43-coupon",
        "subtotal": 500,
        "discountTotal": 20,
        "taxTotal": 10,
        "total": 490,
        "currency": "SGD",
        "status": "paid",
        "provider": "demo_card",
        "gatewayReference": "payment-reference",
        "affiliateId": "m43-affiliate",
        "paidAt": "2026-12-04T17:00:00Z",
        "createdAt": "2026-12-04T17:00:00Z",
        "lines": [
            {"productId": "m43-b", "unitPrice": 200, "quantity": 2, "discount": 20},
            {"productId": "m43-a", "unitPrice": 100, "quantity": 1, "discount": 0},
        ],
    }
    assert site.client.get("/api/v1/store-subscriptions").json()["items"] == [
        {
            "id": "m43-sub",
            "tenantId": "ten-hm",
            "productId": "m43-subscription",
            "learnerProfileId": "m43-learner",
            "status": "active",
            "currentPeriodStart": "2026-12-04T17:00:00Z",
            "currentPeriodEnd": "2027-01-04T17:00:00Z",
            "cancelAtPeriodEnd": False,
            "provider": "demo_card",
            "externalSubscriptionId": None,
        }
    ]
    assert site.client.get("/api/v1/affiliates").json()["items"] == [
        {
            "id": "m43-affiliate",
            "tenantId": "ten-hm",
            "name": "Fictional affiliate",
            "code": "M43-REF",
            "commissionBps": 500,
            "payoutEmail": PAYOUT,
            "status": "active",
        }
    ]
    assert site.client.get("/api/v1/affiliate-conversions").json()["items"] == [
        {
            "id": "m43-conversion",
            "tenantId": "ten-hm",
            "affiliateId": "m43-affiliate",
            "orderId": "m43-paid",
            "commission": 24,
            "currency": "SGD",
            "status": "approved",
        }
    ]


def test_read_errors_and_tenant_isolation(site: Site) -> None:
    for path, _ in ROUTES:
        if "/" not in path:
            assert site.client.get(f"/api/v1/{path}?pageSize=0").status_code == 400
    for path in (
        "store-products/m43-foreign",
        "store-orders/m43-foreign-order",
        "store-products/missing",
        "store-orders/missing",
    ):
        assert site.client.get(f"/api/v1/{path}").status_code == 404


def test_model_parity_and_rls(site: Site) -> None:
    models = (
        StoreProduct,
        StoreProductRef,
        Coupon,
        CouponProduct,
        StoreOrder,
        StoreOrderLine,
        StoreSubscription,
        Affiliate,
        AffiliateConversion,
    )
    with site.owner.connect() as db:
        schema = inspect(db)
        for model in models:
            table = cast(Table, model.__table__)
            assert {
                c["name"]: (c["nullable"], c["type"].compile(dialect=db.dialect))
                for c in schema.get_columns(table.name)
            } == {c.name: (c.nullable, c.type.compile(dialect=db.dialect)) for c in table.columns}
            assert schema.get_pk_constraint(table.name)["constrained_columns"] == list(table.primary_key.columns.keys())
            assert {c["name"] for c in schema.get_check_constraints(table.name)} == {
                c.name for c in table.constraints if isinstance(c, CheckConstraint)
            }
            assert {(c["name"], tuple(c["column_names"])) for c in schema.get_unique_constraints(table.name)} == {
                (c.name, tuple(c.columns.keys())) for c in table.constraints if isinstance(c, UniqueConstraint)
            }
            assert {
                (tuple(fk["constrained_columns"]), fk["referred_table"], tuple(fk["referred_columns"]))
                for fk in schema.get_foreign_keys(table.name)
            } == {
                (tuple(fk.columns.keys()), fk.referred_table.name, tuple(e.column.name for e in fk.elements))
                for fk in table.foreign_key_constraints
            }
            assert db.execute(
                text("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = CAST(:table AS regclass)"),
                {"table": table.name},
            ).one() == (True, True)
    with site.app_db.begin() as db:
        for model in models:
            assert db.scalar(select(func.count()).select_from(cast(Table, model.__table__))) == 0
            assert db.execute(
                text("SELECT has_any_column_privilege(:table, 'UPDATE')"),
                {"table": model.__tablename__},
            ).scalar_one() == (model in (StoreProduct, Coupon, StoreOrder, AffiliateConversion))
        db.execute(text("SELECT set_config('app.tenant_id', 'ten-rv', true)"))
        assert db.execute(text("SELECT id FROM store_products")).scalars().all() == ["m43-foreign"]
        assert db.execute(text("SELECT id FROM store_orders")).scalars().all() == ["m43-foreign-order"]


@pytest.mark.parametrize(
    ("sql", "constraint"),
    [
        ("UPDATE store_orders SET total = 0 WHERE id = 'm43-paid'", "ck_store_orders_total_valid"),
        ("UPDATE store_orders SET buyer_email = 'invalid' WHERE id = 'm43-paid'", "ck_store_orders_email_valid"),
        ("UPDATE coupons SET redemptions = 6 WHERE id = 'm43-coupon'", "ck_coupons_redemptions_valid"),
        ("UPDATE store_order_lines SET unit_price = 210 WHERE order_id = 'm43-paid'", "m43_check_store_order_lines"),
        (
            "UPDATE store_product_refs SET ref_id = 'm43-bundle' WHERE product_id = 'm43-bundle' AND position = 1",
            "m43_check_store_product_refs",
        ),
        ("DELETE FROM store_product_refs WHERE product_id = 'm43-a'", "m43_check_store_product_refs"),
    ],
)
def test_database_refuses_invalid_rows(site: Site, sql: str, constraint: str) -> None:
    with pytest.raises(IntegrityError, match=constraint), site.owner.begin() as db:
        db.execute(text(sql))
