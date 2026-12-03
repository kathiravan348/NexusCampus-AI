"""M41 database test fixtures and small request helpers."""

from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlparse
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import Connection, Engine, create_engine, text

from nexus.modules.m41 import service
from tests.fake_keycloak import FakeKeycloak

TENANT = "ten-hm"
NOW = datetime(2026, 12, 4, 17, tzinfo=UTC)
LEARNER = "m41-learner-a"
OTHER_LEARNER = "m41-learner-b"
PACK = "m41-pack-a"
SESSION = "m41-session-a"


def add_session(
    db: Connection,
    session_id: str,
    *,
    starts_at: datetime = NOW + timedelta(days=1),
    kind: str = "regular",
    status: str = "scheduled",
    capacity: int = 1,
    course_id: str = "m41-course-a",
) -> None:
    db.execute(
        text("""
            INSERT INTO class_sessions (id, tenant_id, course_id, staff_profile_id, kind, starts_at,
                                        ends_at, capacity, status)
            SELECT :id, tenant_id, :course, id, :kind, :start, :end, :capacity, :status
            FROM role_profiles WHERE tenant_id = 'ten-hm' AND kind = 'staff' ORDER BY id LIMIT 1
        """),
        {
            "id": session_id,
            "course": course_id,
            "kind": kind,
            "start": starts_at,
            "end": starts_at + timedelta(hours=1),
            "capacity": capacity,
            "status": status,
        },
    )


@dataclass(frozen=True)
class Site:
    client: TestClient
    owner: Engine
    app_db: Engine
    kc: FakeKeycloak

    def sign_in(self, user_id: str = "usr-hm-weiling", tenant: str = TENANT) -> None:
        self.client.cookies.clear()
        with self.owner.connect() as db:
            email, subject = db.execute(
                text("SELECT email, idp_subject FROM users WHERE id = :id"), {"id": user_id}
            ).one()
        redirect = self.client.get("/api/v1/auth/login", follow_redirects=False)
        query = parse_qs(urlparse(redirect.headers["location"]).query)
        self.kc.claims.update(
            sub=subject or f"m41-test-{user_id}",
            email=email,
            nonce=query["nonce"][0],
            email_verified=True,
            organization={tenant: {"id": tenant}},
        )
        result = self.client.get(
            "/api/v1/auth/callback", params={"state": query["state"][0], "code": "test-code"}, follow_redirects=False
        )
        assert result.status_code == 302, result.text

    def post(self, path: str, body: object, key: str | None = None) -> Response:
        csrf = self.client.cookies.get("nexus_csrf")
        assert csrf is not None
        headers = {"X-CSRF-Token": csrf}
        if key is not None:
            headers["Idempotency-Key"] = key
        return self.client.post(f"/api/v1/{path}", json=body, headers=headers)

    def purchase(self, learner: str = LEARNER, pack: str = PACK, invoice: str | None = None) -> Response:
        return self.post(
            "pack-purchases", {"learnerId": learner, "packId": pack, "feeInvoiceId": invoice}, str(uuid4())
        )


def booking(purchase: str, learner: str = LEARNER, session: str = SESSION, **fields: object) -> dict[str, object]:
    return {
        "purchaseId": purchase,
        "learnerId": learner,
        "sessionId": session,
        "clientId": str(uuid4()),
        "deviceId": None,
        "makeUpForBookingId": None,
        **fields,
    }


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
        db.execute(
            text("""
                INSERT INTO learners (id, tenant_id, institution_id, person_id, role_profile_id,
                                      learner_number, admission_date, status, retention_state)
                SELECT 'm41-learner-' || chr(96 + row_number() OVER ()::int), tenant_id, institution_id, person_id,
                       id, 'M41-' || id, DATE '2025-01-01', 'enrolled', 'active'
                FROM (SELECT * FROM role_profiles
                      WHERE tenant_id = 'ten-hm' AND kind = 'learner' ORDER BY id LIMIT 2) AS profiles
            """)
        )
        db.execute(
            text("""
                INSERT INTO catalogue_courses (id, tenant_id, institution_id, code, name, delivery_mode,
                                               session_minutes, status, created_at, updated_at)
                SELECT 'm41-course-' || suffix, tenant_id, id, 'M41', 'Fictional course',
                       'online', 60, 'active', now(), now()
                FROM institutions CROSS JOIN (VALUES ('a'), ('b'), ('foreign')) AS rows(suffix)
                WHERE (tenant_id = 'ten-hm' AND suffix IN ('a', 'b'))
                   OR (tenant_id = 'ten-rv' AND suffix = 'foreign')
            """)
        )
        db.execute(
            text("""
                INSERT INTO session_packs (id, tenant_id, course_id, name, sessions, validity_days,
                                           price, currency, trial, active)
                VALUES ('m41-pack-a', 'ten-hm', 'm41-course-a', 'Free pack', 1, 30, 0, 'SGD', false, true),
                       ('m41-pack-b', 'ten-hm', 'm41-course-b', 'Other course', 2, 30, 0, 'SGD', false, true),
                       ('m41-pack-trial', 'ten-hm', 'm41-course-a', 'Trial pack', 1, 30, 0, 'SGD', true, true),
                       ('m41-pack-trial2', 'ten-hm', 'm41-course-a', 'Other trial', 1, 30, 0, 'SGD', true, true),
                       ('m41-pack-paid', 'ten-hm', 'm41-course-a', 'Paid pack', 2, 30, 500, 'SGD', false, true),
                       ('m41-pack-off', 'ten-hm', 'm41-course-a', 'Inactive', 1, 30, 0, 'SGD', false, false)
            """)
        )
        add_session(db, SESSION)
    try:
        context = Site(client, owner, app_db, kc)
        context.sign_in()
        yield context
    finally:
        with owner.begin() as db:
            db.execute(text("DELETE FROM practice_feedback WHERE id LIKE 'm41-%'"))
            db.execute(text("DELETE FROM level_exams WHERE id LIKE 'm41-%'"))
            db.execute(text("DELETE FROM media_items WHERE id LIKE 'm41-%'"))
            db.execute(text("DELETE FROM session_bookings WHERE session_id LIKE 'm41-%'"))
            db.execute(text("DELETE FROM class_sessions WHERE id LIKE 'm41-%'"))
            db.execute(text("DELETE FROM pack_purchases WHERE pack_id LIKE 'm41-%'"))
            db.execute(text("DELETE FROM fee_invoices WHERE id LIKE 'm41-%'"))
            db.execute(text("DELETE FROM session_packs WHERE id LIKE 'm41-%'"))
            db.execute(text("DELETE FROM catalogue_courses WHERE id LIKE 'm41-%'"))
            db.execute(text("DELETE FROM learners WHERE id LIKE 'm41-%'"))
            db.execute(text("UPDATE tenants SET region = :region WHERE id = 'ten-hm'"), {"region": region})
            for user_id, subject in subjects:
                db.execute(
                    text("UPDATE users SET idp_subject = :subject WHERE id = :id"), {"id": user_id, "subject": subject}
                )
        owner.dispose()
        app_db.dispose()
