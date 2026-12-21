"""Campus card issue and replacement with real tenant-scoped writes."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m56.test_wallet import wallet_db as wallet_db
from tests.db.m60 import API, GUARDIAN, MANAGER, TEACHER
from tests.fake_keycloak import FakeKeycloak


def test_issue_and_replace(client: TestClient, kc: FakeKeycloak, wallet_db: Engine) -> None:
    with wallet_db.begin() as conn:
        holder = conn.scalar(text("SELECT holder_ref_id FROM campus_cards WHERE id = 'm56-ten-nb-learner'"))
        guardian = conn.scalar(
            text("SELECT id FROM role_profiles WHERE tenant_id = 'ten-nb' AND kind = 'guardian' LIMIT 1")
        )
    assert holder is not None and guardian is not None
    replacement: dict[str, object] = {"cardNumberLast4": "0042", "form": "virtual", "expiresOn": None}
    issue: dict[str, object] = {**replacement, "holderKind": "learner", "holderRefId": holder}
    path = API + "campus-cards"
    old = path + "/m56-ten-nb-learner"

    def send(url: str, body: dict[str, object], key: str | None = None) -> int:
        return client.post(url, json=body, headers={"Idempotency-Key": key or str(uuid4())}).status_code

    for user in (TEACHER, GUARDIAN):
        sign_in(client, kc, **user)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        assert send(path, issue) == 403
    sign_in(client, kc, **MANAGER)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    assert send(path, issue) == 409
    assert send(old + "/replace", replacement) == 409
    assert send(path + "/m56-ten-rv-learner/replace", replacement) == 404
    assert send(path, {**issue, "holderRefId": guardian}) == 422
    with wallet_db.begin() as conn:
        conn.execute(text("UPDATE role_profiles SET status = 'inactive' WHERE id = :id"), {"id": holder})
    try:
        assert send(path, issue) == 422
    finally:
        with wallet_db.begin() as conn:
            conn.execute(text("UPDATE role_profiles SET status = 'active' WHERE id = :id"), {"id": holder})
    assert send(path, {**issue, "cardNumber": "123456789"}) == 422
    yesterday = (datetime.now(UTC).date() - timedelta(days=1)).isoformat()
    assert send(path, {**issue, "expiresOn": yesterday}) == 422
    assert send(old + "/report-lost", {}) == 200
    with wallet_db.connect() as conn:
        before = conn.execute(text("SELECT * FROM campus_cards WHERE id = 'm56-ten-nb-learner'")).one()
    key = str(uuid4())
    response = client.post(path, json=issue, headers={"Idempotency-Key": key})
    assert response.status_code == 201, response.text
    new = response.json()
    assert new["cardNumberLast4"] == "0042"
    assert "cardNumber" not in new
    assert new["issuedOn"] == datetime.now(UTC).date().isoformat()
    with wallet_db.connect() as conn:
        audit = conn.execute(
            text("SELECT changes FROM audit_events WHERE target_id = :id AND action = 'm56.wallet.manage'"),
            {"id": new["id"]},
        ).scalar_one()
        assert {change["field"] for change in audit} == {
            "id",
            "holderKind",
            "holderRefId",
            "cardNumberLast4",
            "form",
            "status",
            "issuedOn",
            "expiresOn",
        }
        assert all(set(change) == {"field", "sensitive"} for change in audit)
    assert send(path, issue, key) in (200, 201, 409)
    assert send(old + "/replace", replacement) == 409
    assert send(path + "/" + new["id"] + "/block", {}) == 200
    response = client.post(old + "/replace", json=replacement, headers={"Idempotency-Key": str(uuid4())})
    assert response.status_code == 201, response.text
    assert response.json()["status"] == "active"
    assert response.json()["holderRefId"] == holder
    with wallet_db.connect() as conn:
        assert conn.execute(text("SELECT * FROM campus_cards WHERE id = 'm56-ten-nb-learner'")).one() == before
        assert (
            conn.scalar(text("SELECT count(*) FROM campus_cards WHERE holder_ref_id = :holder"), {"holder": holder})
            == 3
        )
