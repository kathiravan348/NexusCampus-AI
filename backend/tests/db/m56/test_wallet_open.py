"""M56 wallet opening, authorization and atomic bulk writes."""

from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m56.test_wallet import wallet_db  # noqa: F401
from tests.db.m60 import API, GUARDIAN, MANAGER, TEACHER, TENANT_A
from tests.fake_keycloak import FakeKeycloak


def test_wallet_open(client: TestClient, kc: FakeKeycloak, wallet_db: Engine) -> None:  # noqa: F811
    with wallet_db.begin() as conn:
        holder = conn.scalar(text("SELECT holder_ref_id FROM wallets WHERE id = 'm56-ten-nb-learner'"))
        foreign = conn.scalar(text("SELECT holder_ref_id FROM wallets WHERE id = 'm56-ten-rv-learner'"))
        guardian = conn.scalar(
            text("SELECT id FROM role_profiles WHERE tenant_id = :tenant AND kind = 'guardian' LIMIT 1"),
            {"tenant": TENANT_A},
        )
    assert holder is not None
    body = {"holderKind": "learner", "holderRefId": holder, "currency": "GBP", "lowBalanceAlert": 100}
    for user in (TEACHER, GUARDIAN):
        sign_in(client, kc, **user)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        assert client.post(API + "wallets", json=body, headers={"Idempotency-Key": str(uuid4())}).status_code == 403
    sign_in(client, kc, **MANAGER)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]

    def post(data: dict[str, object]) -> int:
        response = client.post(API + "wallets", json=data, headers={"Idempotency-Key": str(uuid4())})
        return int(response.status_code)

    key = str(uuid4())
    result = client.post(API + "wallets", json=body, headers={"Idempotency-Key": key})
    assert result.status_code == 201, result.text
    row = result.json()
    assert row["balance"] == 0 and row["status"] == "active" and row["lowBalanceAlert"] == 100
    replay = client.post(API + "wallets", json=body, headers={"Idempotency-Key": key})
    assert replay.status_code == 201
    assert replay.json() == row
    assert post(body) == 409
    assert post({**body, "balance": 0}) == 422
    for invalid in (guardian, foreign):
        assert invalid is not None
        assert post({**body, "holderRefId": invalid}) == 422
    with wallet_db.begin() as conn:
        assert (
            conn.scalar(
                text("SELECT count(*) FROM wallets WHERE holder_ref_id = :holder AND currency = 'GBP'"),
                {"holder": holder},
            )
            == 1
        )
        assert (
            conn.scalar(
                text("SELECT count(*) FROM audit_events WHERE target_id = :id AND action = 'm56.wallet.manage'"),
                {"id": row["id"]},
            )
            == 1
        )
        conn.execute(text("UPDATE role_profiles SET status = 'inactive' WHERE id = :id"), {"id": holder})
    try:
        assert post({**body, "currency": "EUR"}) == 422
    finally:
        with wallet_db.begin() as conn:
            conn.execute(text("UPDATE role_profiles SET status = 'active' WHERE id = :id"), {"id": holder})


def test_bulk_open(client: TestClient, kc: FakeKeycloak, wallet_db: Engine) -> None:  # noqa: F811
    with wallet_db.begin() as conn:
        existing = conn.scalar(text("SELECT holder_ref_id FROM wallets WHERE id = 'm56-ten-nb-staff'"))
        staff = list(
            conn.scalars(
                text("SELECT id FROM role_profiles WHERE tenant_id = :tenant AND kind = 'staff' AND status = 'active'"),
                {"tenant": TENANT_A},
            )
        )
    assert existing is not None
    other = next(profile for profile in staff if profile != existing)
    sign_in(client, kc, **MANAGER)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    body = {"holderKind": "staff", "currency": "INR", "holderRefIds": [other, "unknown"]}
    path = API + "wallets/bulk-open"
    response = client.post(path, json=body, headers={"Idempotency-Key": str(uuid4())})
    assert response.status_code == 422, response.text
    with wallet_db.begin() as conn:
        assert (
            conn.scalar(
                text("SELECT count(*) FROM wallets WHERE holder_ref_id = :id AND currency = 'INR'"),
                {"id": other},
            )
            == 0
        )
    response = client.post(
        path, json={**body, "holderRefIds": [existing, other]}, headers={"Idempotency-Key": str(uuid4())}
    )
    assert response.status_code == 201, response.text
    result = response.json()
    assert result["skippedHolderRefIds"] == [existing]
    assert len(result["opened"]) == 1
    assert result["opened"][0]["holderRefId"] == other
    assert result["opened"][0]["balance"] == 0
    assert result["opened"][0]["lowBalanceAlert"] is None
