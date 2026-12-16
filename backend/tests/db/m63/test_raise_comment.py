"""Real database checks for service desk request and comment writes."""

import asyncio
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from typing import cast
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.core.vault import Vault
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m63 import TABLES, seal, seed
from tests.fake_keycloak import FakeKeycloak

REQUESTS = "/api/v1/service-requests"
OWN = "m63-ls-own"
SEALED_TEXT = "Confidential M63 test text"
ARJUN = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}


@pytest.fixture
def desk(test_db: DbUrls, client: TestClient) -> Iterator[Engine]:
    vault: Vault = cast(FastAPI, client.app).state.vault
    cipher = FieldCipher(vault)
    engine = create_engine(test_db.owner_url)
    try:
        with engine.begin() as conn:
            for suffix in ("ls", "rv"):
                seed(conn, suffix, asyncio.run(seal(cipher, f"ten-{suffix}")))
        yield engine
    finally:
        with engine.begin() as conn:
            for table in reversed(TABLES):
                ids = table.c.id
                conn.execute(table.delete().where(ids.like("m63-%") | ids.like("srq-%") | ids.like("sre-%")))
        engine.dispose()


def _headers(client: TestClient, key: str | None = None) -> dict[str, str]:
    headers = {CSRF_HEADER: client.cookies[CSRF_COOKIE]}
    if key is not None:
        headers["Idempotency-Key"] = key
    return headers


def _input(**changes: object) -> dict[str, object]:
    return {
        "clientId": str(uuid4()),
        "kind": "request",
        "catalogueItemId": "m63-ls-catalogue",
        "anonymous": False,
        "subject": SEALED_TEXT,
        "body": SEALED_TEXT,
        "namedPersonIds": [],
        "attachmentFileIds": [],
        **changes,
    }


def _comments(request_id: str) -> str:
    return f"{REQUESTS}/{request_id}/comments"


def test_request_replay_is_bound_to_the_raiser(client: TestClient, kc: FakeKeycloak, desk: Engine) -> None:
    sign_in(client, kc, **ARJUN)
    data = _input()
    created = client.post(REQUESTS, json=data, headers=_headers(client, "raise"))
    assert created.status_code == 201, created.text
    row = created.json()
    assert (row["reference"], row["raisedByPersonId"], row["status"]) == ("SR-0005", "per-ls-arjun", "open")
    assert row["subject"] == row["body"] == SEALED_TEXT
    with desk.begin() as conn:
        stored = conn.execute(
            text("SELECT subject, body, due_by - created_at AS sla FROM service_requests WHERE id = :id"),
            {"id": row["id"]},
        ).one()
        assert all(value.startswith("v1:") and SEALED_TEXT not in value for value in (stored.subject, stored.body))
        assert stored.sla.total_seconds() == 48 * 3600
        conn.execute(text("UPDATE service_requests SET priority = 'high' WHERE id = :id"), {"id": row["id"]})
    for key in ("raise", "raise-new-key"):
        replay = client.post(REQUESTS, json=data, headers=_headers(client, key))
        assert replay.status_code == 200, replay.text
        assert replay.json()["id"] == row["id"] and replay.json()["priority"] == "high"
    sign_in(client, kc)
    assert client.post(REQUESTS, json=data, headers=_headers(client, "different-raiser")).status_code == 409


def test_anonymous_request_has_no_raiser_or_audit_actor(client: TestClient, kc: FakeKeycloak, desk: Engine) -> None:
    sign_in(client, kc, **ARJUN)
    data = _input(kind="grievance", catalogueItemId=None, anonymous=True)
    for field in ("namedPersonIds", "attachmentFileIds"):
        invalid = client.post(
            REQUESTS,
            json={**data, field: ["per-ls-arjun"]},
            headers=_headers(client, f"anonymous-self-{field}"),
        )
        assert invalid.status_code == 422
        assert invalid.json()["error"]["details"][0]["path"] == field
    created = client.post(REQUESTS, json=data, headers=_headers(client, "anonymous"))
    assert created.status_code == 201, created.text
    row_id = created.json()["id"]
    assert created.json()["raisedByPersonId"] is None
    with desk.connect() as conn:
        stored = conn.execute(
            text("SELECT raised_by_person_id, due_by - created_at AS sla FROM service_requests WHERE id = :id"),
            {"id": row_id},
        ).one()
        assert stored.raised_by_person_id is None and stored.sla.total_seconds() == 72 * 3600
        audit = conn.execute(
            text("SELECT actor_kind, actor_id, changes FROM audit_events WHERE target_id = :id"),
            {"id": row_id},
        ).one()
        assert (audit.actor_kind, audit.actor_id) == ("system", None)
        assert {change["field"] for change in audit.changes} == {"subject", "body"}
        assert SEALED_TEXT not in str(audit.changes)
        assert (
            conn.scalar(
                text("SELECT count(*) FROM service_request_events WHERE service_request_id = :id"), {"id": row_id}
            )
            == 0
        )
    assert client.get(f"{REQUESTS}/{row_id}").status_code == 404
    assert client.post(_comments(row_id), json={}, headers=_headers(client, "anonymous-comment")).status_code == 404
    for key in ("anonymous", "anonymous-new-key"):
        assert client.post(REQUESTS, json=data, headers=_headers(client, key)).status_code == 409


def test_comment_scope_replay_and_first_response(client: TestClient, kc: FakeKeycloak, desk: Engine) -> None:
    sign_in(client, kc, **ARJUN)
    internal = {"text": SEALED_TEXT, "visibility": "internal"}
    denied = client.post(_comments(OWN), json=internal, headers=_headers(client, "requester-internal"))
    assert denied.status_code == 422 and denied.json()["error"]["details"][0]["path"] == "visibility"
    posted = client.post(
        _comments(OWN), json={**internal, "visibility": "requester"}, headers=_headers(client, "requester")
    )
    assert posted.status_code == 201, posted.text
    assert client.get(f"{REQUESTS}/{OWN}").json()["firstRespondedAt"] is None

    sign_in(client, kc)
    for request_id in ("m63-ls-named", "m63-rv-own"):
        assert client.post(_comments(request_id), json={}, headers=_headers(client, "hidden")).status_code == 404
    posted = client.post(_comments(OWN), json=internal, headers=_headers(client, "manager"))
    assert posted.status_code == 201, posted.text
    event = posted.json()
    assert event["text"] == SEALED_TEXT and event["actorPersonId"] == "per-ls-priya"
    assert client.get(f"{REQUESTS}/{OWN}").json()["firstRespondedAt"] == event["createdAt"]
    again = client.post(_comments(OWN), json=internal, headers=_headers(client, "manager"))
    assert again.status_code == 201 and again.json() == event
    with desk.begin() as conn:
        sealed = conn.scalar(text("SELECT text FROM service_request_events WHERE id = :id"), {"id": event["id"]})
        assert sealed.startswith("v1:") and SEALED_TEXT not in sealed
        conn.execute(
            text("UPDATE service_requests SET status = 'closed', resolved_at = now() WHERE id = :id"), {"id": OWN}
        )
    assert client.post(_comments(OWN), json=internal, headers=_headers(client, "closed")).status_code == 409


def test_guard_order_and_field_validation(client: TestClient, kc: FakeKeycloak, desk: Engine) -> None:
    assert client.post(REQUESTS, json={}).status_code == 401
    sign_in(client, kc)
    assert client.post(REQUESTS, json={}, headers=_headers(client)).status_code == 400
    assert client.post(_comments("missing"), json={}, headers=_headers(client, "k" * 129)).status_code == 400
    assert client.post(REQUESTS, json={}, headers=_headers(client, "invalid-body")).status_code == 422
    for change, field in (
        ({"catalogueItemId": "m63-rv-catalogue"}, "catalogueItemId"),
        ({"kind": "grievance", "catalogueItemId": None, "namedPersonIds": ["per-rv-helen"]}, "namedPersonIds"),
        ({"attachmentFileIds": ["same", "same"]}, "attachmentFileIds"),
    ):
        result = client.post(REQUESTS, json=_input(**change), headers=_headers(client, field))
        assert result.status_code == 422 and result.json()["error"]["details"][0]["path"] == field
    switch = text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-ls' AND module_id = 'M63'")
    with desk.begin() as conn:
        conn.execute(switch, {"enabled": False})
    try:
        for url in (REQUESTS, _comments(OWN)):
            response = client.post(url, json={}, headers=_headers(client))
            assert response.status_code == 403 and response.json()["error"]["code"] == "module_disabled"
    finally:
        with desk.begin() as conn:
            conn.execute(switch, {"enabled": True})


@pytest.mark.usefixtures("desk")
def test_concurrent_raises_have_distinct_references(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    with ThreadPoolExecutor(max_workers=2) as executor:
        calls = [
            executor.submit(client.post, REQUESTS, json=_input(), headers=_headers(client, f"concurrent-{index}"))
            for index in range(2)
        ]
        replies = [call.result() for call in calls]
    assert [reply.status_code for reply in replies] == [201, 201]
    assert {reply.json()["reference"] for reply in replies} == {"SR-0005", "SR-0006"}
