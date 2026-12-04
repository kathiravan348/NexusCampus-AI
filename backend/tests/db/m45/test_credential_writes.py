"""Credential writes through real tenant transactions and in-memory OpenBao Transit."""

import asyncio
import json
import logging
import re
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from typing import cast
from uuid import UUID

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import Engine, text

from nexus.core.errors import ApiError
from nexus.core.vault import FakeVault, key_name
from nexus.modules.m45 import public, service, writes
from tests.db.m45.test_credential_public import LimiterProbe
from tests.db.m45.test_credential_reads import PATH, _sign_in
from tests.db.m45.test_credential_reads import owner as owner
from tests.db.m45.test_credential_reads import records as records
from tests.fake_keycloak import FakeKeycloak

NOW = datetime(2026, 12, 3, 18, 30, tzinfo=UTC)
BODY = {
    "templateId": "m45-test-template-a",
    "learnerId": "m45-test-learner",
    "evidenceEntryIds": ["m45-test-entry-2", "m45-test-entry-1"],
}
TARGET = f"{PATH}/m45-test-1"


@pytest.fixture
def transit(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, owner: Engine, records: dict[str, str]
) -> Iterator[FakeVault]:
    vault = FakeVault()
    monkeypatch.setattr(cast(FastAPI, client.app).state, "vault", vault, raising=False)
    monkeypatch.setattr(service, "_now", lambda: NOW)
    yield vault
    with owner.begin() as db:
        cached = db.execute(text("DELETE FROM idempotency_keys WHERE tenant_id = :tenant RETURNING 1"), records).all()
    assert not cached


def _headers(client: TestClient, key: str | None = None) -> dict[str, str]:
    headers = {"X-CSRF-Token": client.cookies.get("nexus_csrf") or ""}
    if key is not None:
        headers["Idempotency-Key"] = key
    return headers


def _post(client: TestClient, path: str, body: object, key: str = "m45-write") -> Response:
    return client.post(path, json=body, headers=_headers(client, key))


def _error(response: Response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    assert response.json()["error"]["code"] == code


def test_issue_replay_and_revoke(
    client: TestClient,
    kc: FakeKeycloak,
    owner: Engine,
    records: dict[str, str],
    transit: FakeVault,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    _sign_in(client, kc, records["issuer_email"])
    monkeypatch.setattr(public, "_limiter", lambda _request: LimiterProbe())
    with owner.begin() as db:
        db.execute(text("UPDATE credential_templates SET validity_months = 1 WHERE id = 'm45-test-template-a'"))
        db.execute(
            text("UPDATE role_profiles SET effective_from = DATE '2026-12-04' WHERE id = :staff_profile"), records
        )
    caplog.set_level(logging.INFO)
    allocated: Iterator[str] = iter(("TESTCODE001", "NEWTESTCODE1"))
    monkeypatch.setattr(writes, "_code", lambda: next(allocated))
    created = _post(client, PATH, BODY)
    assert created.status_code == 201, created.text
    item = created.json()
    code, credential_id = item["verificationCode"], item["id"]
    assert code == "NEWTESTCODE1"
    assert re.fullmatch(r"[A-Z0-9]{12}", code)
    assert UUID(item["credentialUri"]).version == 4
    assert re.fullmatch(r"sha256\$[0-9a-f]{64}", item["recipientIdentityHash"])
    assert item["issuedByStaffProfileId"] == records["staff_profile"]
    assert item["evidenceEntryIds"] == BODY["evidenceEntryIds"]
    assert item["issuedAt"] == "2026-12-03T18:30:00Z"
    assert item["expiresAt"] == "2027-01-03T18:30:00Z"
    assert item["statusListIndex"] == 3
    assert item["issuerId"].startswith("did:web:")
    assert item["proof"] == {
        "type": "DataIntegrityProof",
        "verificationMethod": item["issuerId"] + "#key-1",
        "created": item["issuedAt"],
    }
    assert not {"signature", "requestKeys"} & item.keys()
    assert client.get(f"{PATH}/{credential_id}").json() == item
    assert item in client.get(PATH).json()["items"]

    key = key_name(records["tenant"], f"credential_signing_{records['institution']}")
    with owner.connect() as db:
        signature, keys = db.execute(
            text("SELECT signature, request_keys FROM issued_credentials WHERE id = :id"), {"id": credential_id}
        ).one()
    assert len(keys) == 1 and re.fullmatch(r"[0-9a-f]{64}", keys[0])
    unsigned = {name: value for name, value in item.items() if name != "proof"}
    payload = json.dumps(unsigned, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()
    assert asyncio.run(transit.verify(key, payload, signature))
    assert not asyncio.run(transit.verify(key, payload + b" ", signature))
    assert signature not in created.text

    verification_path = f"/api/v1/credential-verifications/{code}"
    verified = client.get(verification_path)
    assert verified.json() == {
        "verificationCode": code,
        "result": "valid",
        "kind": "badge",
        "credentialName": "Test badge",
        "institutionName": "Fictional Academy",
        "issuedOn": "2026-12-04",
        "expiresOn": "2027-01-04",
    }
    reason = "Fictional private reason"
    revoke_path = f"{PATH}/{credential_id}/revoke"
    revoked = _post(client, revoke_path, {"reason": f" {reason} "})
    assert revoked.status_code == 200, revoked.text
    assert revoked.json() == item | {"status": "revoked", "revokedAt": item["issuedAt"], "revokedReason": reason}
    assert signature not in revoked.text
    _error(_post(client, revoke_path, {"reason": reason}, "another-revoke"), 409, "conflict")
    assert client.get(verification_path).json() == verified.json() | {"result": "revoked"}
    replay = _post(client, PATH, BODY)
    assert replay.status_code == 200 and replay.json() == revoked.json()
    assert _post(client, revoke_path, {}).json() == revoked.json()
    mismatched = _post(client, PATH, BODY | {"evidenceEntryIds": []})
    _error(mismatched, 409, "conflict")

    with owner.connect() as db:
        audits = db.execute(
            text("SELECT action, row_to_json(a)::text FROM audit_events a WHERE target_id = :id ORDER BY seq"),
            {"id": credential_id},
        ).all()
    assert [action for action, _ in audits] == ["m45.credential.issued", "m45.credential.revoked"]
    for sensitive in (code, signature, reason, item["recipientIdentityHash"]):
        assert all(sensitive not in row.getMessage() for row in caplog.records if row.name != "httpx2")
        assert all(sensitive not in audit for _, audit in audits)
        assert sensitive not in mismatched.text


def test_write_checks(
    client: TestClient, kc: FakeKeycloak, owner: Engine, records: dict[str, str], transit: FakeVault
) -> None:
    _error(client.post(PATH, content=b"{"), 401, "unauthorized")
    _sign_in(client, kc, records["denied_email"])
    with owner.begin() as db:
        db.execute(
            text("UPDATE entitlements SET enabled = false WHERE tenant_id = :tenant AND module_id = 'M45'"), records
        )
    _error(client.post(PATH, content=b"{", headers=_headers(client)), 403, "module_disabled")
    with owner.begin() as db:
        db.execute(
            text("UPDATE entitlements SET enabled = true WHERE tenant_id = :tenant AND module_id = 'M45'"), records
        )
    _error(client.post(PATH, content=b"{", headers=_headers(client)), 403, "forbidden")
    _sign_in(client, kc, records["learner_email"])
    _error(client.post(f"{TARGET}/revoke", content=b"{", headers=_headers(client)), 403, "forbidden")
    _sign_in(client, kc, records["issuer_email"])
    _error(client.post(f"{TARGET}/share", content=b"{", headers=_headers(client)), 403, "forbidden")
    with owner.begin() as db:
        db.execute(
            text("UPDATE role_profiles SET effective_from = DATE '2026-12-05' WHERE id = :staff_profile"), records
        )
    _error(client.post(PATH, content=b"{", headers=_headers(client)), 403, "forbidden")
    with owner.begin() as db:
        db.execute(
            text("UPDATE role_profiles SET effective_from = DATE '2026-12-04' WHERE id = :staff_profile"), records
        )
    _error(_post(client, PATH, {}, " "), 400, "invalid_request")
    _error(client.post(f"{PATH}/unknown/revoke", content=b"{", headers=_headers(client)), 400, "invalid_request")
    malformed = client.post(PATH, content=b"{", headers=_headers(client, "m45-write"))
    _error(malformed, 422, "invalid_request")
    for payload in (BODY | {"evidenceEntryIds": ["duplicate", "duplicate"]}, BODY | {"TESTCODE001": "private"}):
        response = _post(client, PATH, payload)
        _error(response, 422, "invalid_request")
        assert "TESTCODE001" not in response.text and "private" not in response.text
    _error(_post(client, f"{PATH}/unknown/revoke", {}), 422, "invalid_request")
    _error(_post(client, f"{PATH}/unknown/revoke", {"reason": "Retired"}), 404, "not_found")
    for field in ("templateId", "learnerId"):
        _error(_post(client, PATH, BODY | {field: "unknown"}), 404, "not_found")
    _error(_post(client, PATH, BODY | {"evidenceEntryIds": ["unknown"]}), 409, "conflict")
    with owner.begin() as db:
        db.execute(text("UPDATE credential_templates SET status = 'retired' WHERE id = 'm45-test-template-a'"))
    _error(_post(client, PATH, BODY), 409, "conflict")
    assert not transit.signing


def test_share_and_replay(
    client: TestClient, kc: FakeKeycloak, owner: Engine, records: dict[str, str], transit: FakeVault
) -> None:
    path = f"{TARGET}/share"
    _sign_in(client, kc, records["guardian_email"])
    _error(_post(client, path, {"shared": False}), 403, "forbidden")
    with owner.begin() as db:
        db.execute(text("UPDATE role_profiles SET kind = 'learner' WHERE id = 'm45-test-profile-guardian'"))
    _error(_post(client, path, {"shared": False}), 404, "not_found")
    _sign_in(client, kc, records["learner_email"])
    with owner.begin() as db:
        db.execute(
            text("UPDATE role_profiles SET effective_to = DATE '2026-12-03' WHERE id = :learner_profile"), records
        )
    _error(client.post(path, content=b"{", headers=_headers(client)), 403, "forbidden")
    with owner.begin() as db:
        db.execute(
            text("UPDATE role_profiles SET effective_to = DATE '2026-12-04' WHERE id = :learner_profile"), records
        )
    _error(client.post(path, content=b"{", headers=_headers(client)), 400, "invalid_request")
    _error(_post(client, path, {"shared": "false"}), 422, "invalid_request")
    hidden = _post(client, path, {"shared": False})
    assert hidden.status_code == 200 and hidden.json() == {"credentialIds": ["m45-test-1", "m45-test-2"]}
    assert client.get(TARGET).status_code == 200
    _sign_in(client, kc, records["guardian_email"])
    assert client.get(TARGET).status_code == 404
    _sign_in(client, kc, records["learner_email"])
    shown = _post(client, path, {"shared": True}, "show")
    assert shown.status_code == 200 and shown.json() == {"credentialIds": ["m45-test-2"]}
    _sign_in(client, kc, records["guardian_email"])
    assert client.get(TARGET).status_code == 200
    _sign_in(client, kc, records["learner_email"])
    replay = _post(client, path, {"shared": False})
    assert replay.status_code == 200 and replay.json() == shown.json()
    with owner.connect() as db:
        shares = db.execute(
            text(
                "SELECT count(*) FROM audit_events WHERE action = 'm45.credential.shared' AND target_id = 'm45-test-1'"
            )
        ).scalar_one()
    assert shares == 2


@pytest.mark.parametrize("same_body", [True, False])
def test_concurrent_issue(
    client: TestClient, kc: FakeKeycloak, records: dict[str, str], transit: FakeVault, same_body: bool
) -> None:
    _sign_in(client, kc, records["issuer_email"])
    second_body = BODY if same_body else BODY | {"evidenceEntryIds": []}
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(
            pool.map(
                lambda body, key: _post(client, PATH, body, key),
                (BODY, second_body, BODY),
                ("repeat", "repeat", "another"),
            )
        )
    created = [response.json() for response in results if response.status_code == 201]
    assert {item["statusListIndex"] for item in created} == {3, 4}
    assert len({item["verificationCode"] for item in created}) == 2
    assert len({item["recipientIdentityHash"] for item in created}) == 2
    assert len({item["id"] for item in created}) == 2
    first, second, other = results
    assert other.status_code == 201
    assert sorted([first.status_code, second.status_code]) == ([200, 201] if same_body else [201, 409])
    if same_body:
        assert first.json() == second.json()
    else:
        _error(next(response for response in (first, second) if response.status_code == 409), 409, "conflict")


def test_pdf_and_signing_failure(
    client: TestClient,
    kc: FakeKeycloak,
    owner: Engine,
    records: dict[str, str],
    transit: FakeVault,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _sign_in(client, kc, records["issuer_email"])
    monkeypatch.setattr(service, "_now", lambda: NOW + timedelta(days=1))
    _error(_post(client, f"{TARGET}/revoke", {"reason": "Expired"}), 409, "conflict")

    async def unavailable(_name: str, _data: bytes) -> str:
        raise ApiError(503, "internal", "Signing unavailable.")

    monkeypatch.setattr(transit, "sign", unavailable)
    _error(_post(client, PATH, BODY), 503, "internal")
    assert client.get(PATH).json()["total"] == 2
    with owner.begin() as db:
        db.execute(text("UPDATE credential_templates SET format = 'pdf_only' WHERE id = 'm45-test-template-a'"))
    created = _post(client, PATH, BODY)
    assert created.status_code == 201
    assert created.json()["proof"] is None
    assert created.json()["statusListIndex"] is None
    assert created.json()["expiresAt"] is None
