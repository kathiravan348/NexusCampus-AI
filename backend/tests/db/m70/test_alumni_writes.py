"""M70 alumni and event write tests."""

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import key, manager, post
from tests.db.m60 import API, GUARDIAN, TENANT_A, grant_role_permission, revoke_role_permission, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m70 import alumni_db as alumni_db
from tests.db.m70 import alumnus_input, event_input
from tests.fake_keycloak import FakeKeycloak


def test_alumni_writes(client: TestClient, kc: FakeKeycloak, alumni_db: Engine) -> None:
    manager(client, kc)
    with alumni_db.begin() as conn:
        learner = tenant_ids(conn, TENANT_A)["learner"]
    body = alumnus_input(learner)
    assert client.post(API + "alumni", json=body).status_code == 422
    headers = key()
    added = client.post(API + "alumni", json=body, headers=headers)
    assert added.status_code == 201, added.text
    assert client.post(API + "alumni", json=body, headers=headers).json() == added.json()
    assert added.json()["email"] is None
    post(client, "alumni", body, 409)
    path = f"alumni/{added.json()['id']}"
    assert client.patch(API + path, json={"city": "New city"}, headers=key()).status_code == 200
    headers = key()
    consent = client.post(API + path + "/consent", json={"consentToContact": True}, headers=headers)
    assert consent.status_code == 200, consent.text
    assert consent.json()["email"] == body["email"]
    post(client, path + "/consent", {"consentToContact": False}, 200)
    replay = client.post(API + path + "/consent", json={"consentToContact": True}, headers=headers)
    assert replay.status_code == 200, replay.text
    assert replay.json()["email"] is None and replay.json()["phone"] is None
    post(client, path + "/status", {"status": "unsubscribed"}, 200)
    post(client, path + "/consent", {"consentToContact": True}, 409)
    post(client, path + "/status", {"status": "active"}, 200)
    post(client, path + "/status", {"status": "deceased"}, 200)
    post(client, path + "/status", {"status": "active"}, 409)


def test_event_writes(client: TestClient, kc: FakeKeycloak, alumni_db: Engine) -> None:
    manager(client, kc)
    post(client, "alumni-events", {**event_input(), "venue": None}, 422)
    row = post(client, "alumni-events", event_input(), 201)
    path = f"alumni-events/{row['id']}"
    assert client.patch(API + path, json={"venue": None}, headers=key()).status_code == 422
    assert client.patch(API + path, json={"title": "New title"}, headers=key()).status_code == 200
    post(client, path + "/status", {"status": "completed"}, 409)
    post(client, path + "/status", {"status": "published"}, 200)
    post(client, path + "/status", {"status": "completed"}, 200)
    assert client.patch(API + path, json={"title": "New title"}, headers=key()).status_code == 409


def test_permissions_and_staff_profile(client: TestClient, kc: FakeKeycloak, alumni_db: Engine) -> None:
    manager(client, kc)
    permissions = ("m70.alumni.read", "m70.alumni.manage")
    with alumni_db.begin() as conn:
        held = set(
            conn.scalars(
                text("""
            SELECT permission_code FROM role_permissions
            WHERE tenant_id = 'ten-nb' AND role_id = 'role-nb-guardian'
        """)
            )
        )
    sign_in(client, kc, **GUARDIAN)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    assert client.get(API + "alumni").status_code == 403
    with alumni_db.begin() as conn:
        for permission in permissions:
            if permission not in held:
                grant_role_permission(conn, TENANT_A, "role-nb-guardian", permission)
    try:
        sign_in(client, kc, **GUARDIAN)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        assert client.get(API + "alumni").status_code == 200
        assert client.get(API + "donations").status_code == 403
        post(client, "alumni", alumnus_input(), 403)
        post(client, "endowment-funds", {}, 403)
    finally:
        with alumni_db.begin() as conn:
            for permission in permissions:
                if permission not in held:
                    revoke_role_permission(conn, TENANT_A, "role-nb-guardian", permission)
