"""Wallet posting, card and offline tap writes."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m56.test_wallet import wallet_db as wallet_db
from tests.db.m60 import API, GUARDIAN, MANAGER
from tests.db.m60.test_visitor_writes import _post
from tests.fake_keycloak import FakeKeycloak


def test_wallet_writes(client: TestClient, kc: FakeKeycloak, wallet_db: Engine) -> None:
    sign_in(client, kc, **MANAGER)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    wallet = API + "wallets/m56-ten-nb-learner"
    body = {"kind": "adjustment", "amount": 100, "reversesEntryId": None}
    assert client.post(wallet + "/entries", json=body).status_code == 422
    assert client.patch(wallet, json={"status": "frozen"}).status_code == 422
    headers = {"Idempotency-Key": str(uuid4())}
    response = client.post(wallet + "/entries", json=body, headers=headers)
    assert response.status_code == 201, response.text
    entry = response.json()
    assert client.post(wallet + "/entries", json=body, headers=headers).json() == entry
    assert client.get(wallet).json()["balance"] == 100
    reverse = {"kind": "reversal", "amount": -100, "reversesEntryId": entry["id"]}
    _post(client, "wallets/m56-ten-nb-learner/entries", {**reverse, "amount": -99}, 422, field="amount")
    _post(client, "wallets/m56-ten-nb-learner/entries", {**body, "amount": -101}, 409)
    response = client.post(wallet + "/entries", json=reverse, headers={"Idempotency-Key": str(uuid4())})
    assert response.status_code == 201, response.text
    assert client.get(wallet).json()["balance"] == 0
    response = client.post(wallet + "/entries", json=reverse, headers={"Idempotency-Key": str(uuid4())})
    assert response.status_code == 409
    response = client.patch(wallet, json={"status": "frozen"}, headers={"Idempotency-Key": str(uuid4())})
    assert response.status_code == 200, response.text
    _post(client, "wallets/m56-ten-nb-learner/entries", {**body, "amount": -1}, 409)
    _post(client, "wallets/m56-ten-nb-learner/entries", body, 201)
    _post(client, "wallets/m56-ten-nb-learner/entries", {**body, "amount": -1}, 409)
    _post(client, "wallets/m56-ten-nb-learner/entries", {**reverse, "amount": -99}, 409)
    _post(client, "wallets/m56-ten-nb-staff/entries", reverse, 422, field="reversesEntryId")
    _post(client, "wallets/m56-ten-rv-learner/entries", body, 404)
    with wallet_db.begin() as conn:
        conn.execute(text("UPDATE wallets SET status = 'closed' WHERE id = 'm56-ten-nb-learner'"))
    response = client.patch(wallet, json={"status": "active"}, headers={"Idempotency-Key": str(uuid4())})
    assert response.status_code == 409


def test_card_and_tap(client: TestClient, kc: FakeKeycloak, wallet_db: Engine) -> None:
    sign_in(client, kc, **MANAGER)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    card = API + "campus-cards/m56-ten-nb-learner"
    assert client.post(card + "/report-lost").status_code == 422
    assert client.post(card + "/block").status_code == 422
    response = client.post(card + "/report-lost", headers={"Idempotency-Key": str(uuid4())})
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "lost"
    _post(client, "campus-cards/m56-ten-nb-learner/report-lost", {}, 409)
    response = client.post(card + "/block", headers={"Idempotency-Key": str(uuid4())})
    assert response.status_code == 200, response.text
    body = {
        "cardId": "m56-ten-nb-learner",
        "readerId": "reader-1",
        "at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "result": "denied",
        "deniedReason": "card_blocked",
        "clientId": str(uuid4()),
        "deviceId": "reader-1",
    }
    response = client.post(API + "access-taps", json=body)
    assert response.status_code == 201, response.text
    replay = client.post(API + "access-taps", json=body)
    assert replay.status_code == 200
    assert replay.json() == response.json()
    assert client.post(API + "access-taps", json={**body, "deviceId": "reader-2"}).status_code == 409
    _post(client, "campus-cards/m56-ten-nb-learner/block", {}, 409)
    _post(client, "campus-cards/m56-ten-rv-learner/block", {}, 404)
    _post(client, "access-taps", {**body, "cardId": "missing"}, 200, key=None)
    _post(client, "access-taps", {**body, "cardId": "missing", "clientId": str(uuid4())}, 404, key=None)
    future = (datetime.now(UTC) + timedelta(minutes=6)).isoformat().replace("+00:00", "Z")
    _post(client, "access-taps", {**body, "at": future, "clientId": str(uuid4())}, 422, field="at", key=None)
    assert client.get(API + "access-taps?result=denied").json()["total"] == 1
    assert client.get(API + "access-taps?result=granted").json()["total"] == 0
    assert client.get(API + "access-taps?result=unknown").status_code == 422
    older = (datetime.now(UTC) - timedelta(days=1)).isoformat().replace("+00:00", "Z")
    older_tap = _post(client, "access-taps", {**body, "at": older, "clientId": str(uuid4())}, 201, key=None).json()
    taps = client.get(API + "access-taps?cardId=m56-ten-nb-learner").json()["items"]
    assert [row["id"] for row in taps] == [response.json()["id"], older_tap["id"]]
    sign_in(client, kc, **GUARDIAN)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    _post(client, "access-taps", body, 403, key=None)
    _post(client, "campus-cards/m56-ten-nb-learner/block", {}, 403)


def test_top_up_and_limit(client: TestClient, kc: FakeKeycloak, wallet_db: Engine) -> None:
    # Give the manager the self-service write permissions temporarily so both wallet kinds can be tested.
    added: list[tuple[str, str]] = []
    with wallet_db.begin() as conn:
        for permission in ("m56.wallet.topup", "m56.limit.set"):
            roles = conn.scalars(
                text("""
                    INSERT INTO role_permissions (tenant_id, role_id, permission_code)
                    SELECT tenant_id, role_id, :permission FROM role_permissions
                    WHERE tenant_id = 'ten-nb' AND permission_code = 'm56.wallet.manage'
                    ON CONFLICT DO NOTHING RETURNING role_id
                """),
                {"permission": permission},
            )
            added.extend((role, permission) for role in roles)
    try:
        sign_in(client, kc, **MANAGER)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        path = "wallets/m56-ten-nb-learner"
        body = {"amount": 500, "currency": "INR", "provider": " Demo ", "providerReference": "ref-1"}
        assert client.post(API + path + "/top-ups", json=body).status_code == 422
        _post(client, path + "/top-ups", {**body, "currency": "USD"}, 422, field="currency")
        key = str(uuid4())
        top_up = _post(client, path + "/top-ups", body, 201, key=key).json()
        assert top_up["provider"] == "Demo"
        assert _post(client, path + "/top-ups", body, 201, key=key).json() == top_up
        assert client.get(API + path).json()["balance"] == 500
        assert client.get(API + path + "/top-ups?status=succeeded").json()["total"] == 1
        assert client.get(API + path + "/entries?kind=top_up").json()["total"] == 1
        newer = _post(client, path + "/top-ups", {**body, "providerReference": "ref-2"}, 201).json()
        top_ups = client.get(API + path + "/top-ups").json()["items"]
        assert [row["id"] for row in top_ups] == [newer["id"], top_up["id"]]
        assert client.get(API + path).json()["balance"] == 1000
        limit = {"dailyLimit": 100, "weeklyLimit": 500, "blockedCategories": ["canteen"]}
        assert client.put(API + path + "/spending-limit", json=limit).status_code == 422
        response = client.put(API + path + "/spending-limit", json=limit, headers={"Idempotency-Key": str(uuid4())})
        assert response.status_code == 200, response.text
        assert client.get(API + path + "/spending-limit").json() == response.json()
        updated = client.put(
            API + path + "/spending-limit",
            json={**limit, "dailyLimit": 200},
            headers={"Idempotency-Key": str(uuid4())},
        )
        assert updated.status_code == 200, updated.text
        assert updated.json()["id"] == response.json()["id"]
        assert updated.json()["dailyLimit"] == 200
        response = client.put(
            API + "wallets/m56-ten-nb-staff/spending-limit", json=limit, headers={"Idempotency-Key": str(uuid4())}
        )
        assert response.status_code == 403
        response = client.patch(API + path, json={"status": "frozen"}, headers={"Idempotency-Key": str(uuid4())})
        assert response.status_code == 200
        _post(client, path + "/top-ups", body, 409)
    finally:
        with wallet_db.begin() as conn:
            for role, permission in added:
                conn.execute(
                    text("""
                        DELETE FROM role_permissions WHERE tenant_id = 'ten-nb'
                        AND role_id = :role AND permission_code = :permission
                    """),
                    {"role": role, "permission": permission},
                )
