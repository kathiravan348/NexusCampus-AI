"""M43 staff access, write precedence, replay and refunds."""

from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from nexus.modules.m43.service import MANAGE, ORDER_READ, STORE_READ
from tests.db.m43 import ADMIN, BUYER, PAYOUT, Site
from tests.db.m43 import site as site

PUBLISH = "store-products/m43-a/publish"
ARCHIVE = "store-products/m43-b/archive"
COUPON = "coupons/m43-coupon/active"
REFUND = "store-orders/m43-paid/refund"
WRITES = (PUBLISH, ARCHIVE, COUPON, REFUND)


def test_writes_require_authentication(client: TestClient) -> None:
    for path in WRITES:
        assert client.post(f"/api/v1/{path}").status_code == 401


def test_entitlement_precedes_write_permissions(site: Site) -> None:
    site.sign_in("usr-hm-mei")
    with site.owner.begin() as db:
        enabled = db.execute(
            text("SELECT enabled FROM entitlements WHERE tenant_id = 'ten-hm' AND module_id = 'M43'")
        ).scalar_one()
        db.execute(text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-hm' AND module_id = 'M43'"))
    try:
        for path in WRITES:
            response = site.post(path, body={"active": "invalid"})
            assert response.status_code == 403
            assert response.json()["error"]["code"] == "module_disabled"
    finally:
        with site.owner.begin() as db:
            db.execute(
                text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-hm' AND module_id = 'M43'"),
                {"enabled": enabled},
            )


@pytest.mark.parametrize(
    ("permission", "paths"),
    [(STORE_READ, WRITES[:3]), (ORDER_READ, (REFUND,)), (MANAGE, WRITES)],
)
def test_write_permissions_precede_target_and_key(site: Site, permission: str, paths: tuple[str, ...]) -> None:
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
        for path in paths:
            resource, _, action = path.split("/")
            response = site.post(f"{resource}/missing/{action}", body={})
            assert response.status_code == 403, response.text
            assert response.json()["error"]["code"] == "forbidden"
    finally:
        with site.owner.begin() as db:
            db.execute(
                text("""
                    INSERT INTO role_permissions (role_id, tenant_id, permission_code)
                    VALUES (:role_id, :tenant_id, :permission_code)
                """),
                [dict(row) for row in removed],
            )


def test_active_staff_uses_the_institution_date_and_is_rechecked_on_replay(site: Site) -> None:
    initial = site.post(PUBLISH, "clock")
    assert initial.status_code == 200, initial.text
    with site.owner.begin() as db:
        profile_id, old_end = db.execute(
            text("""
                SELECT p.id, p.effective_to FROM role_profiles AS p
                JOIN users AS u ON (u.person_id, u.tenant_id) = (p.person_id, p.tenant_id)
                WHERE u.id = :admin AND p.kind = 'staff'
            """),
            {"admin": ADMIN},
        ).one()
        db.execute(text("UPDATE role_profiles SET effective_to = DATE '2026-12-04' WHERE id = :id"), {"id": profile_id})
    try:
        for path in WRITES:
            response = site.post(path, "clock")
            assert response.status_code == 403, response.text
            assert response.json()["error"]["code"] == "forbidden"
    finally:
        with site.owner.begin() as db:
            db.execute(
                text("UPDATE role_profiles SET effective_to = :end WHERE id = :id"),
                {"end": old_end, "id": profile_id},
            )


def test_write_target_then_key_then_body(site: Site, caplog: pytest.LogCaptureFixture) -> None:
    for path in (
        "store-products/m43-foreign/publish",
        "store-products/m43-foreign/archive",
        "coupons/missing/active",
        "store-orders/m43-foreign-order/refund",
    ):
        assert site.post(path, body={}).status_code == 404
    for path in WRITES:
        for key in (None, "  "):
            response = site.post(path, key, {})
            assert response.status_code == 400
            assert response.json()["error"]["details"][0]["path"] == "Idempotency-Key"
    bad = site.post(COUPON, "invalid", {"active": BUYER, PAYOUT: BUYER})
    assert bad.status_code == 422
    assert bad.json()["error"]["details"] == [
        {"path": "active", "message": "Invalid store field"},
        {"path": "body", "message": "Invalid store field"},
    ]
    assert all(private not in bad.text and private not in caplog.text for private in (BUYER, PAYOUT))


def test_publish_and_archive_bundle(site: Site) -> None:
    for suffix in ("bundle", "wrong-currency", "wrong-tenant", "foreign-course", "b"):
        assert site.post(f"store-products/m43-{suffix}/publish", "conflict").status_code == 409
    assert site.post("store-products/m43-a/archive", "draft").status_code == 409

    response = site.post(PUBLISH, "shared-key")
    assert response.status_code == 200, response.text
    published = response.json()
    assert published["copySource"] == "ai_draft" and published["description"] == "Fictional copy"
    assert published["updatedAt"] == "2026-12-04T17:00:00Z"
    assert published["status"] == "published"
    with site.owner.connect() as db:
        staff_id = db.execute(
            text("""
                SELECT p.id FROM role_profiles AS p
                JOIN users AS u ON (u.person_id, u.tenant_id) = (p.person_id, p.tenant_id)
                WHERE u.id = :admin AND p.kind = 'staff'
            """),
            {"admin": ADMIN},
        ).scalar_one()
    assert published["publishedByStaffProfileId"] == staff_id
    assert site.post(PUBLISH, "shared-key").json() == published
    assert site.post(PUBLISH, "new-key").status_code == 409
    assert site.post("store-products/m43-bundle/publish", "shared-key").status_code == 200
    assert site.post(ARCHIVE, "shared-key").status_code == 409
    assert site.post("store-products/m43-bundle/archive", "shared-key").status_code == 200
    archived = site.post(ARCHIVE, "shared-key")
    assert archived.status_code == 200
    assert archived.json()["status"] == "archived"
    assert archived.json()["publishedByStaffProfileId"] is not None
    assert site.post(ARCHIVE, "shared-key").json() == archived.json()
    assert site.post(ARCHIVE, "new-key").status_code == 409


def test_publishing_bundle_and_archiving_component_cannot_both_succeed(site: Site) -> None:
    assert site.post(PUBLISH, "setup").status_code == 200
    with ThreadPoolExecutor(max_workers=2) as workers:
        publish = workers.submit(site.post, "store-products/m43-bundle/publish", "parallel")
        archive = workers.submit(site.post, ARCHIVE, "parallel")
        assert sorted((publish.result().status_code, archive.result().status_code)) == [200, 409]


def test_coupon_replay_precedes_body_and_preserves_earlier_keys(site: Site) -> None:
    for suffix in ("expired", "used"):
        assert site.post(f"coupons/m43-{suffix}/active", "activate", {"active": True}).status_code == 409
    assert site.post(COUPON, "already-on", {"active": True}).status_code == 409
    disabled = site.post(COUPON, "toggle-off", {"active": False})
    assert disabled.status_code == 200
    assert disabled.json()["active"] is False and disabled.json()["redemptions"] == 1
    assert site.post(COUPON, "toggle-off", {"bad": True}).json() == disabled.json()
    enabled = site.post(COUPON, "toggle-on", {"active": True})
    assert enabled.status_code == 200 and enabled.json()["active"] is True
    assert site.post(COUPON, "toggle-off", {"active": False}).json() == enabled.json()


def test_refund_and_conversion_are_committed_together(site: Site, caplog: pytest.LogCaptureFixture) -> None:
    assert site.post("store-orders/m43-pending/refund", "pending").status_code == 409
    external = site.post("store-orders/m43-provider/refund", "external")
    assert external.status_code == 409
    assert external.json()["error"]["code"] == "conflict"
    assert external.json()["error"]["details"] == [{"path": "provider", "message": "provider_unavailable"}]
    assert site.client.get("/api/v1/store-orders/m43-provider").json()["status"] == "paid"
    before = site.client.get("/api/v1/store-orders/m43-paid").json()
    refund = site.post(REFUND, "refund")
    assert refund.status_code == 200, refund.text
    assert refund.json() == {**before, "status": "refunded"}
    assert site.post(REFUND, "refund").json() == refund.json()
    assert site.post(REFUND, "again").status_code == 409
    assert site.post("store-orders/m43-fulfilled/refund", "refund").status_code == 200
    assert site.client.get("/api/v1/affiliate-conversions").json()["items"][0]["status"] == "reversed"
    assert site.client.get("/api/v1/coupons").json()["items"][0]["redemptions"] == 1
    assert all(private not in caplog.text for private in (BUYER, PAYOUT))


def test_audit_records_ids_once_per_change(site: Site, caplog: pytest.LogCaptureFixture) -> None:
    with site.owner.connect() as db:
        start = db.scalar(text("SELECT coalesce(max(seq), 0) FROM audit_events WHERE tenant_id = 'ten-hm'"))
    for path, body in ((PUBLISH, None), (ARCHIVE, None), (COUPON, {"active": False}), (REFUND, None)):
        for _ in range(2):
            assert site.post(path, "audited", body).status_code == 200
    with site.owner.connect() as db:
        events = db.execute(
            text("""
                SELECT action, actor_id, target_id, changes, to_jsonb(audit_events)::text
                FROM audit_events WHERE tenant_id = 'ten-hm' AND module_id = 'M43' AND seq > :start ORDER BY seq
            """),
            {"start": start},
        ).all()
    assert [(action, actor, target, changes) for action, actor, target, changes, _ in events] == [
        ("m43.product.published", ADMIN, "m43-a", []),
        ("m43.product.archived", ADMIN, "m43-b", []),
        ("m43.coupon.switched", ADMIN, "m43-coupon", []),
        ("m43.order.refunded", ADMIN, "m43-paid", []),
    ]
    for private in (BUYER, PAYOUT, "payment-reference"):
        assert private not in caplog.text
        assert all(private not in event[-1] for event in events)
