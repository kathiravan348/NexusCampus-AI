"""Sealed replay responses and 24 h idempotency-key purge (NEX-341, D133, V-2, V-4)."""

import asyncio
import json
import re
from collections.abc import Iterator
from importlib import import_module
from types import SimpleNamespace
from typing import Any, cast

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text

from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.idempotency import RESPONSE_FIELD, _purpose, _unseal_response
from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.core.vault import FakeVault, key_name
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

CIPHER = re.compile(r"^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$")
THREAD = "nex341-thread"
URL = f"/api/v1/message-threads/{THREAD}/messages"
BODY = "PRIVATE_REPLAY_BODY_NEX341"


def _headers(client: TestClient, key: str) -> dict[str, str]:
    return {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or "", "Idempotency-Key": key}


@pytest.fixture
def thread(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO message_threads (id, tenant_id, institution_id, kind, subject, participant_person_ids, "
                "archived) VALUES (:id, 'ten-ls', 'ins-ls', 'direct', 'Sealed replay', "
                "ARRAY['per-ls-priya', 'per-ls-sunita'], false)"
            ),
            {"id": THREAD},
        )
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM idempotency_keys WHERE key LIKE 'nex341-%'"))
            conn.execute(text("DELETE FROM thread_messages WHERE thread_id = :id"), {"id": THREAD})
            conn.execute(text("DELETE FROM message_threads WHERE id = :id"), {"id": THREAD})
        engine.dispose()


def test_sealed_replay_legacy_rows_and_destroyed_key(client: TestClient, kc: FakeKeycloak, thread: Engine) -> None:
    sign_in(client, kc)
    first = client.post(URL, json={"body": BODY}, headers=_headers(client, "nex341-sealed-1"))
    assert first.status_code == 201, first.text
    assert "idempotent-replay" not in first.headers
    message = first.json()
    assert message["body"] == BODY

    with thread.connect() as conn:
        kind, stored = conn.execute(
            text(
                "SELECT jsonb_typeof(response), response #>> '{}' FROM idempotency_keys "
                "WHERE tenant_id = 'ten-ls' AND key = 'nex341-sealed-1'"
            )
        ).one()
    assert kind == "string" and CIPHER.match(stored) and BODY not in stored
    cipher: FieldCipher = cast(FastAPI, client.app).state.field_cipher
    decrypted = asyncio.run(cipher.decrypt(key_name("ten-ls", "tenant_data"), RESPONSE_FIELD, stored))
    assert json.loads(decrypted) == message

    # Replay inside the 24 h window decrypts and returns the original body, status and header.
    replay = client.post(URL, json={"body": BODY}, headers=_headers(client, "nex341-sealed-1"))
    assert replay.status_code == 201 and replay.headers["idempotent-replay"] == "true"
    assert replay.json() == message
    with thread.connect() as conn:
        assert conn.scalar(text("SELECT count(*) FROM thread_messages WHERE thread_id = :id"), {"id": THREAD}) == 1

    # Legacy JSON object and array rows written before 0065 still replay unchanged.
    legacy_object = {**message, "body": "Legacy object replay"}
    for legacy in (legacy_object, [1, "legacy-array"]):
        with thread.begin() as conn:
            conn.execute(
                text("UPDATE idempotency_keys SET response = CAST(:r AS jsonb) WHERE key = 'nex341-sealed-1'"),
                {"r": json.dumps(legacy)},
            )
        legacy_replay = client.post(URL, json={"body": BODY}, headers=_headers(client, "nex341-sealed-1"))
        assert legacy_replay.status_code == 201 and legacy_replay.headers["idempotent-replay"] == "true"
        assert legacy_replay.json() == legacy

    # A tampered ciphertext string answers 409 conflict, never 500 or the ciphertext.
    tampered = "v1:1:bm9wZQ==:bm9wZQ=="
    with thread.begin() as conn:
        conn.execute(
            text("UPDATE idempotency_keys SET response = CAST(:r AS jsonb) WHERE key = 'nex341-sealed-1'"),
            {"r": json.dumps(tampered)},
        )
    bad = client.post(URL, json={"body": BODY}, headers=_headers(client, "nex341-sealed-1"))
    assert bad.status_code == 409 and bad.json()["error"]["code"] == "conflict"
    assert bad.json()["error"]["details"][0]["path"] == "Idempotency-Key"
    assert tampered not in bad.text

    # Destroying the tenant key makes replay answer 409 conflict (retry with a new key), never 500 or ciphertext.
    second = client.post(URL, json={"body": BODY}, headers=_headers(client, "nex341-sealed-2"))
    assert second.status_code == 201, second.text
    with thread.connect() as conn:
        sealed_second = conn.scalar(
            text("SELECT response #>> '{}' FROM idempotency_keys WHERE key = 'nex341-sealed-2'")
        )
    assert isinstance(sealed_second, str) and CIPHER.match(sealed_second)

    vault: FakeVault = cast(FastAPI, client.app).state.vault
    data_key = key_name("ten-ls", "tenant_data")
    asyncio.run(vault.destroy(data_key))
    cipher.forget(data_key)

    shredded = client.post(URL, json={"body": BODY}, headers=_headers(client, "nex341-sealed-2"))
    assert shredded.status_code == 409 and shredded.json()["error"]["code"] == "conflict"
    assert shredded.json()["error"]["details"][0]["path"] == "Idempotency-Key"
    assert "retry with a new key" in shredded.json()["error"]["message"].lower()
    assert BODY not in shredded.text and sealed_second not in shredded.text


def test_unsealable_response_stores_no_body(
    client: TestClient, kc: FakeKeycloak, thread: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A committed write whose response key is missing (e.g. no `field_health` key provisioned) or whose key service
    is down still answers 2xx, stores no body (never plaintext), and replays its status without a body — never a
    `500` or a key stuck "still running" (review fix)."""
    monkeypatch.setattr("nexus.core.idempotency._response_key", lambda tenant_id, module: "tenant-missing-key")
    sign_in(client, kc)
    first = client.post(URL, json={"body": BODY}, headers=_headers(client, "nex341-unsealed"))
    assert first.status_code == 201 and first.json()["body"] == BODY
    with thread.connect() as conn:
        status, stored = conn.execute(
            text("SELECT status_code, response FROM idempotency_keys WHERE key = 'nex341-unsealed'")
        ).one()
    assert status == 201 and stored is None
    replay = client.post(URL, json={"body": BODY}, headers=_headers(client, "nex341-unsealed"))
    assert replay.status_code == 201 and replay.headers["idempotent-replay"] == "true"
    assert replay.content == b""
    with thread.connect() as conn:
        assert conn.scalar(text("SELECT count(*) FROM thread_messages WHERE thread_id = :id"), {"id": THREAD}) == 1


def test_expired_keys_purged_only_for_request_tenant(client: TestClient, kc: FakeKeycloak, thread: Engine) -> None:
    sign_in(client, kc)
    with thread.begin() as conn:
        rv_user = conn.scalar(text("SELECT id FROM users WHERE tenant_id = 'ten-rv' ORDER BY id LIMIT 1"))
        assert rv_user is not None
        rows = (
            ("ten-ls", "nex341-exp-ls", "usr-ls-priya", 25),
            ("ten-ls", "nex341-fresh-ls", "usr-ls-priya", 1),
            ("ten-rv", "nex341-exp-rv", rv_user, 25),
        )
        for tenant_id, key, user_id, age_hours in rows:
            conn.execute(
                text(
                    "INSERT INTO idempotency_keys (tenant_id, key, user_id, request_hash, status_code, response, "
                    "created_at) VALUES (:t, :k, :u, repeat('a', 64), 201, NULL, now() - make_interval(hours => :h))"
                ),
                {"t": tenant_id, "k": key, "u": user_id, "h": age_hours},
            )

    res = client.post(URL, json={"body": "Trigger purge"}, headers=_headers(client, "nex341-trigger"))
    assert res.status_code == 201, res.text

    with thread.connect() as conn:
        remaining = {
            (row.tenant_id, row.key)
            for row in conn.execute(text("SELECT tenant_id, key FROM idempotency_keys WHERE key LIKE 'nex341-%'")).all()
        }
    assert ("ten-ls", "nex341-exp-ls") not in remaining
    assert ("ten-ls", "nex341-fresh-ls") in remaining
    assert ("ten-ls", "nex341-trigger") in remaining
    assert ("ten-rv", "nex341-exp-rv") in remaining


def test_health_module_purpose_and_migration_0065(thread: Engine) -> None:
    assert (_purpose("M13"), _purpose("M38"), _purpose("m13"), _purpose("M24")) == (
        "field_health",
        "field_health",
        "field_health",
        "tenant_data",
    )

    async def _health_round_trip() -> None:
        vault = FakeVault()
        health_key = key_name("ten-ls", "field_health")
        data_key = key_name("ten-ls", "tenant_data")
        await vault.create_key(health_key)
        await vault.create_key(data_key)
        cipher = FieldCipher(vault)
        req: Any = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(field_cipher=cipher)))
        sealed = await cipher.encrypt(health_key, RESPONSE_FIELD, json.dumps({"ok": True}))
        assert await _unseal_response(req, "ten-ls", "M13", sealed) == {"ok": True}
        assert await _unseal_response(req, "ten-ls", "M38", sealed) == {"ok": True}
        # Cannot decrypt an M13 health-key ciphertext under a tenant_data module.
        with pytest.raises(ApiError) as wrong_mod:
            await _unseal_response(req, "ten-ls", "M24", sealed)
        assert wrong_mod.value.status == 409 and wrong_mod.value.code == "conflict"
        # Destroying field_health blocks M13 replay with 409 even while tenant_data remains active.
        await vault.destroy(health_key)
        cipher.forget(health_key)
        with pytest.raises(ApiError) as destroyed:
            await _unseal_response(req, "ten-ls", "M13", sealed)
        assert destroyed.value.status == 409 and destroyed.value.code == "conflict"

    asyncio.run(_health_round_trip())

    # Index exists and 0065 upgrade deletes expired rows across all tenants under forced RLS.
    with thread.connect() as conn:
        indexes = {idx["name"]: idx["column_names"] for idx in inspect(conn).get_indexes("idempotency_keys")}
        assert indexes.get("ix_idempotency_keys_tenant_created") == ["tenant_id", "created_at"]

    migration = import_module("migrations.versions.0065_idempotency_purge")
    with thread.connect() as conn, conn.begin() as txn, Operations.context(MigrationContext.configure(conn)):
        rv_user = conn.scalar(text("SELECT id FROM users WHERE tenant_id = 'ten-rv' ORDER BY id LIMIT 1"))
        assert rv_user is not None
        migration.downgrade()
        assert "ix_idempotency_keys_tenant_created" not in {
            idx["name"] for idx in inspect(conn).get_indexes("idempotency_keys")
        }
        for tenant_id, key, user_id, age_hours in (
            ("ten-ls", "nex341-mig-exp-ls", "usr-ls-priya", 25),
            ("ten-rv", "nex341-mig-exp-rv", rv_user, 25),
            ("ten-ls", "nex341-mig-fresh-ls", "usr-ls-priya", 1),
        ):
            conn.execute(
                text(
                    "INSERT INTO idempotency_keys (tenant_id, key, user_id, request_hash, status_code, response, "
                    "created_at) VALUES (:t, :k, :u, repeat('b', 64), 200, NULL, now() - make_interval(hours => :h))"
                ),
                {"t": tenant_id, "k": key, "u": user_id, "h": age_hours},
            )
        migration.upgrade()
        assert "ix_idempotency_keys_tenant_created" in {
            idx["name"] for idx in inspect(conn).get_indexes("idempotency_keys")
        }
        conn.execute(text("SET LOCAL row_security = off"))
        kept = {
            row.key
            for row in conn.execute(text("SELECT key FROM idempotency_keys WHERE key LIKE 'nex341-mig-%'")).all()
        }
        assert kept == {"nex341-mig-fresh-ls"}
        txn.rollback()
