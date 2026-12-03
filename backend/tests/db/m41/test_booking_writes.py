"""M41 write precedence, idempotency, cancellation and concurrency."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from uuid import uuid4

import pytest
from sqlalchemy import text

from nexus.modules.m41 import service
from tests.db.m41 import LEARNER, NOW, OTHER_LEARNER, PACK, Site, add_session, booking
from tests.db.m41 import site as site


def test_purchase_check_order_and_replay(site: Site, caplog: pytest.LogCaptureFixture) -> None:
    raw = {"packId": PACK, "learnerId": LEARNER, "feeInvoiceId": None}
    assert site.post("pack-purchases", {"packId": "missing"}).status_code == 400
    assert site.post("pack-purchases", {"packId": "missing"}, "bad").status_code == 422
    assert site.purchase(pack="absent").status_code == 404
    assert site.purchase(learner="absent").status_code == 404
    assert site.purchase(pack="m41-pack-off", invoice="absent").status_code == 404
    assert site.purchase(pack="m41-pack-off").status_code == 409

    created = site.post("pack-purchases", raw, "purchase-key")
    assert created.status_code == 201, created.text
    data = created.json()
    assert (data["status"], data["sessionsTotal"], data["sessionsUsed"]) == ("active", 1, 0)
    assert data["expiresOn"] == "2027-01-04"
    assert data["purchasedAt"] == "2026-12-04T17:00:00Z"
    assert site.post("pack-purchases", raw, "purchase-key").status_code == 200
    replay = site.post("pack-purchases", {"packId": "absent"}, "purchase-key")
    assert (replay.status_code, replay.json()) == (200, data)
    long_key = "x" * 256
    second = site.post("pack-purchases", raw, long_key)
    assert second.status_code == 201
    assert site.post("pack-purchases", {}, long_key).json() == second.json()
    assert site.purchase(pack="m41-pack-trial").status_code == 201
    assert site.purchase(pack="m41-pack-trial2").status_code == 409

    private_marker = "PII-example-must-not-appear"
    invalid = site.post("pack-purchases", {**raw, "extra": private_marker}, "sensitive")
    assert invalid.status_code == 422
    assert invalid.json()["error"]["details"] == [{"path": "body", "message": "Invalid session course field"}]
    assert private_marker not in invalid.text
    assert private_marker not in caplog.text
    with site.owner.connect() as db:
        audit = db.execute(
            text("SELECT action, changes FROM audit_events WHERE target_id = :id"), {"id": data["id"]}
        ).all()
    assert audit == [("m41.pack.purchased", [])]


def test_invoice_validation(site: Site) -> None:
    with site.owner.begin() as db:
        db.execute(
            text("""
                INSERT INTO fee_invoices (id, tenant_id, learner_id, invoice_number, currency, issued_on,
                                          due_on, lines, total, paid, status, created_at, updated_at)
                SELECT 'm41-invoice-' || suffix, 'ten-hm', learner, 'M41-' || suffix, currency,
                       DATE '2026-12-04', DATE '2026-12-05', '[{}]'::jsonb, 500, 0, status, now(), now()
                FROM (VALUES ('valid', 'm41-learner-a', 'SGD', 'issued'),
                             ('currency', 'm41-learner-a', 'INR', 'issued'),
                             ('learner', 'm41-learner-b', 'SGD', 'issued'),
                             ('draft', 'm41-learner-a', 'SGD', 'draft'),
                             ('void', 'm41-learner-a', 'SGD', 'void'),
                             ('written_off', 'm41-learner-a', 'SGD', 'written_off'))
                     AS rows(suffix, learner, currency, status)
            """)
        )
    assert site.purchase(pack="m41-pack-paid").status_code == 422
    assert site.purchase(invoice="m41-invoice-valid").status_code == 422
    for suffix in ("currency", "learner", "draft", "void", "written_off"):
        response = site.purchase(pack="m41-pack-paid", invoice=f"m41-invoice-{suffix}")
        assert response.status_code == 422
        assert response.json()["error"]["details"][0]["path"] == "feeInvoiceId"
    paid = site.purchase(pack="m41-pack-paid", invoice="m41-invoice-valid")
    assert paid.status_code == 201, paid.text
    assert paid.json()["feeInvoiceId"] == "m41-invoice-valid"
    assert site.purchase(pack="m41-pack-paid", invoice="m41-invoice-valid").status_code == 422


def test_module_and_staff_checks_precede_header_and_validation(site: Site) -> None:
    site.sign_in("usr-hm-priya")
    teacher = site.post("session-bookings", {})
    assert teacher.status_code == 403
    assert teacher.json()["error"]["code"] == "forbidden"
    site.sign_in("usr-hm-mei")
    assert site.client.get("/api/v1/session-packs").status_code == 403
    assert site.post("session-bookings", {}).status_code == 403
    site.sign_in("usr-hm-priya")
    with site.owner.begin() as db:
        db.execute(text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-hm' AND module_id = 'M41'"))
    try:
        response = site.post("session-bookings", {})
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "module_disabled"
    finally:
        with site.owner.begin() as db:
            db.execute(text("UPDATE entitlements SET enabled = true WHERE tenant_id = 'ten-hm' AND module_id = 'M41'"))


def test_staff_profile_expires_on_the_institution_date(site: Site) -> None:
    with site.owner.begin() as db:
        profile_id, original_end = db.execute(
            text("""
                SELECT id, effective_to FROM role_profiles
                WHERE person_id = 'per-hm-weiling' AND kind = 'staff'
            """)
        ).one()
        db.execute(text("UPDATE role_profiles SET effective_to = DATE '2026-12-04' WHERE id = :id"), {"id": profile_id})
    try:
        response = site.post("pack-purchases", {})
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "forbidden"
    finally:
        with site.owner.begin() as db:
            db.execute(
                text("UPDATE role_profiles SET effective_to = :end WHERE id = :id"),
                {"id": profile_id, "end": original_end},
            )


def test_book_validation_and_replay(site: Site) -> None:
    purchase_id = site.purchase().json()["id"]
    assert site.post("session-bookings", {"sessionId": "missing"}, "invalid").status_code == 422
    for field in ("sessionId", "learnerId", "purchaseId", "makeUpForBookingId"):
        raw = booking(purchase_id, **{field: "missing"})
        assert site.post("session-bookings", raw, field).status_code == 404

    raw = booking(purchase_id)
    created = site.post("session-bookings", raw, "book")
    assert created.status_code == 201, created.text
    data = created.json()
    assert data["status"] == "booked" and data["deductsSession"] is True
    assert data["clientId"] == raw["clientId"]
    for key, body in (("book", {}), ("other", {"clientId": raw["clientId"]})):
        replay = site.post("session-bookings", body, key)
        assert (replay.status_code, replay.json()) == (200, data)
    assert site.post("session-bookings", booking(purchase_id), "full").status_code == 409
    with site.owner.connect() as db:
        assert db.execute(
            text("SELECT sessions_used, status FROM pack_purchases WHERE id = :id"), {"id": purchase_id}
        ).one() == (1, "exhausted")
        assert db.execute(
            text("SELECT action, changes FROM audit_events WHERE target_id = :id"), {"id": data["id"]}
        ).all() == [("m41.session.booked", [])]


@pytest.mark.parametrize(
    ("starts_in", "by", "returned"),
    [
        (timedelta(days=1), "learner", True),
        (timedelta(days=1, seconds=-1), "learner", False),
        (timedelta(seconds=1), "institution", True),
    ],
)
def test_cancel_window_and_replay(site: Site, starts_in: timedelta, by: str, returned: bool) -> None:
    purchase = site.purchase().json()["id"]
    with site.owner.begin() as db:
        add_session(db, "m41-session-window", starts_at=NOW + starts_in)
    response = site.post("session-bookings", booking(purchase, session="m41-session-window"), "book")
    assert response.status_code == 201, response.text
    booking_id = response.json()["id"]
    path = f"session-bookings/{booking_id}/cancel"
    assert site.post("session-bookings/missing/cancel", {}).status_code == 404
    assert site.post(path, {"by": by}).status_code == 400
    assert site.post(path, {"by": "other"}, "cancel").status_code == 422
    cancelled = site.post(path, {"by": by}, "cancel")
    assert cancelled.status_code == 200, cancelled.text
    assert cancelled.json()["deductsSession"] is (not returned)
    assert cancelled.json()["status"] == f"cancelled_by_{by}"
    same = site.post(path, {}, "cancel")
    assert (same.status_code, same.json()) == (200, cancelled.json())
    assert site.post(path, {"by": by}, "again").status_code == 409
    booking_replay = site.post("session-bookings", {}, "book")
    assert booking_replay.json() == cancelled.json()
    with site.owner.connect() as db:
        used, status = db.execute(
            text("SELECT sessions_used, status FROM pack_purchases WHERE id = :id"), {"id": purchase}
        ).one()
        assert (used, status) == ((0, "active") if returned else (1, "exhausted"))
        audit = db.execute(
            text("SELECT action, changes FROM audit_events WHERE target_id = :id ORDER BY seq"), {"id": booking_id}
        ).all()
    assert audit == [("m41.session.booked", []), ("m41.session.cancelled", [])]


def test_session_and_purchase_conflicts(site: Site, monkeypatch: pytest.MonkeyPatch) -> None:
    with site.owner.begin() as db:
        add_session(db, "m41-session-started", starts_at=NOW)
        add_session(db, "m41-session-done", status="done")
        add_session(db, "m41-session-trial", kind="trial")
        add_session(db, "m41-session-large", capacity=3)
    purchase = site.purchase().json()["id"]
    other_course = site.purchase(pack="m41-pack-b").json()["id"]
    assert site.post("session-bookings", booking(purchase, learner=OTHER_LEARNER), "owner").status_code == 409
    assert site.post("session-bookings", booking(other_course), "course").status_code == 409
    for session in ("m41-session-started", "m41-session-done", "m41-session-trial"):
        assert site.post("session-bookings", booking(purchase, session=session), session).status_code == 409

    created = site.post("session-bookings", booking(purchase, session="m41-session-large"), "large")
    assert created.status_code == 201, created.text
    fresh = site.purchase().json()["id"]
    duplicate = site.post("session-bookings", booking(fresh, session="m41-session-large"), "duplicate")
    assert duplicate.status_code == 409
    assert site.post("session-bookings", booking(purchase), "exhausted").status_code == 409
    monkeypatch.setattr(service, "now", lambda: NOW + timedelta(days=1))
    assert (
        site.post(f"session-bookings/{created.json()['id']}/cancel", {"by": "institution"}, "late").status_code == 409
    )
    monkeypatch.setattr(service, "now", lambda: NOW)
    with site.owner.begin() as db:
        db.execute(text("UPDATE pack_purchases SET expires_on = DATE '2026-12-04' WHERE id = :id"), {"id": fresh})
    assert site.post("session-bookings", booking(fresh), "expired").status_code == 409


def test_make_up_for_own_no_show_once(site: Site) -> None:
    purchase = site.purchase().json()["id"]
    fresh = site.purchase().json()["id"]
    with site.owner.begin() as db:
        add_session(db, "m41-session-remedial", kind="make_up")
        add_session(db, "m41-session-second", kind="make_up")
    original = site.post("session-bookings", booking(purchase), "missed").json()["id"]
    tentative = booking(fresh, session="m41-session-remedial", makeUpForBookingId=original)
    assert site.post("session-bookings", tentative, "still-booked").status_code == 409
    with site.owner.begin() as db:
        db.execute(text("UPDATE session_bookings SET status = 'no_show' WHERE id = :id"), {"id": original})
    result = site.post("session-bookings", tentative, "valid-make-up")
    assert result.status_code == 201, result.text
    assert result.json()["deductsSession"] is False
    assert result.json()["makeUpForBookingId"] == original
    second = booking(fresh, session="m41-session-second", makeUpForBookingId=original)
    assert site.post("session-bookings", second, "repeat-make-up").status_code == 409


def test_two_bookings_for_last_seat(site: Site) -> None:
    purchase = site.purchase().json()["id"]
    other_purchase = site.purchase(learner=OTHER_LEARNER).json()["id"]
    with ThreadPoolExecutor(max_workers=2) as pool:
        requests = [
            pool.submit(site.post, "session-bookings", booking(pid, learner), str(uuid4()))
            for pid, learner in ((purchase, LEARNER), (other_purchase, OTHER_LEARNER))
        ]
    assert sorted(result.result().status_code for result in requests) == [201, 409]
    with site.owner.connect() as db:
        assert (
            db.execute(
                text("SELECT sum(sessions_used) FROM pack_purchases WHERE id IN (:a, :b)"),
                {"a": purchase, "b": other_purchase},
            ).scalar_one()
            == 1
        )
