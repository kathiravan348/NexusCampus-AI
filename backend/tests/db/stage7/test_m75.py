"""Integrations hub: secrets are shown once and never kept readable; a client can do no more than its maker (D270)."""

import asyncio
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from typing import Any, cast
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from nexus.core.fieldcrypto import FieldCipher
from nexus.modules.m75.service import SIGNING_SECRET
from tests.db.conftest import DbUrls
from tests.db.stage7 import API, OTHER, TENANT, audited, insert, owner, person, read, send, staff_of
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m74 import without
from tests.fake_keycloak import FakeKeycloak

NOW = datetime(2026, 12, 22, 9, tzinfo=UTC)
CLIENT = {"name": "Demo reader", "scopes": ["m01.institution.read"], "rateLimitPerMinute": 60}
HOOK = {"url": "https://hooks.riverside.example/nexus?k=1", "eventTypes": ["m17.roll.marked"]}
COUNTS = '{"read": 0, "created": 0, "updated": 0, "skipped": 0, "failed": 0}'


@pytest.fixture
def hub(stage7_db: Engine) -> Iterator[Engine]:
    """One connected service of Riverside and one of another tenant, with jobs, matches and suggestions."""
    with stage7_db.begin() as conn:
        for tenant, key in ((TENANT, "rv"), (OTHER, "nb")):
            con = f"m75-con-{key}"
            insert(
                conn,
                "integration_connections",
                id=con,
                tenant_id=tenant,
                kind="oneroster",
                provider_key="demo-sis",
                name="Demo SIS",
                status="connected",
                connected_at=NOW,
                created_at=NOW,
            )
            job = {"tenant_id": tenant, "connection_id": con, "direction": "import", "created_at": NOW}
            for status, started, finished in (
                ("queued", None, None),
                ("running", NOW, None),
                ("succeeded", NOW, NOW + timedelta(minutes=5)),
            ):
                conn.execute(
                    text(
                        "INSERT INTO integration_sync_jobs (id, tenant_id, connection_id, direction, entity, status, "
                        "started_at, finished_at, counts, created_at) VALUES (:id, :tenant_id, :connection_id, "
                        ":direction, 'person', :status, :s, :f, CAST(:c AS jsonb), :created_at)"
                    ),
                    {
                        **job,
                        "id": f"m75-job-{key}-{status}",
                        "status": status,
                        "s": started,
                        "f": finished,
                        "c": COUNTS,
                    },
                )
            insert(
                conn,
                "integration_field_mappings",
                id=f"m75-map-{key}",
                tenant_id=tenant,
                connection_id=con,
                standard="oneroster_1_2",
                entity="person",
                external_field="givenName",
                nexus_field="person.firstName",
                transform="trim",
                required=True,
                position=0,
                updated_at=NOW,
            )
            for name, external, nexus in (
                ("free", "middleName", "person.middleName"),
                ("same", "secondName", "person.middleName"),
                ("taken", "nickName", "person.firstName"),
            ):
                insert(
                    conn,
                    "integration_mapping_suggestions",
                    id=f"m75-sug-{key}-{name}",
                    tenant_id=tenant,
                    connection_id=con,
                    entity="person",
                    external_field=external,
                    nexus_field=nexus,
                    transform="none",
                    confidence=0.9,
                    reasons=["Matching names"],
                    decision="pending",
                    created_at=NOW,
                )
    yield stage7_db


def once(client: TestClient, path: str, body: object, expected: int) -> dict[str, Any]:
    """Sends the same request twice: the second must be refused, because the secret was never kept."""
    headers = {"Idempotency-Key": str(uuid4())}
    first = client.post(API + path, json=body, headers=headers)
    assert first.status_code == expected, first.text
    again = client.post(API + path, json=body, headers=headers)
    assert again.status_code == 409
    return cast(dict[str, Any], first.json())


def dump(engine: Engine) -> str:
    """Everything the change may have left behind in the database."""
    with engine.connect() as conn:
        tables = ("api_clients", "webhook_subscriptions", "audit_events", "idempotency_keys", "domain_events_outbox")
        return "".join(str(conn.execute(text(f"SELECT * FROM {name}")).all()) for name in tables)  # noqa: S608


def test_a_client_gets_only_what_its_maker_may_hand_on(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    offered = client.get(API + "api-client-scopes").json()
    codes = {row["code"] for row in offered}
    assert "m01.institution.read" in codes and "m02.user.read" in codes
    assert not any(row["sensitive"] or row["moduleId"] == "M75" for row in offered)
    assert not any(code.startswith("m02.") and not code.endswith(".read") for code in codes)
    for scope in ("m75.integrations.read", "m02.user.invite", "m01.unknown.read"):
        send(client, "POST", "api-clients", {**CLIENT, "scopes": [scope]}, 422)
    changes: tuple[dict[str, object], ...] = (
        {"rateLimitPerMinute": 9},
        {"scopes": []},
        {"scopes": ["m01.institution.read"] * 2},
        {"name": " "},
    )
    for change in changes:
        send(client, "POST", "api-clients", {**CLIENT, **change}, 422)
    with without(stage7_db, "m01.institution.read"):
        send(client, "POST", "api-clients", CLIENT, 422)
    once(client, "api-clients", CLIENT, 201)
    with stage7_db.connect() as conn:
        grants = conn.scalar(text("SELECT grants FROM api_clients"))
    assert grants and all(item["code"] == "m01.institution.read" and item["kind"] != "own" for item in grants)


def test_client_secrets(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    made = once(client, "api-clients", CLIENT, 201)
    [row] = read(client, "api-clients")
    assert row["clientId"] == made["clientId"] and row["secretLast4"] == made["secret"][-4:]
    assert made["secret"] not in dump(stage7_db) and made["secret"] not in str(row)
    path = f"api-clients/{row['id']}"

    new = once(client, f"{path}/secret", None, 200)
    assert new["secret"] != made["secret"]
    with stage7_db.connect() as conn:
        assert conn.scalar(text("SELECT secret_hash FROM api_clients")) == sha256(new["secret"].encode()).hexdigest()
        assert audited(conn, row["id"]) == ["secretRotatedAt"]
    assert send(client, "POST", f"{path}/status", {"status": "suspended"}, 200)["status"] == "suspended"
    send(client, "POST", f"{path}/status", {"status": "suspended"}, 409)
    assert send(client, "POST", f"{path}/status", {"status": "revoked"}, 200)["revokedAt"] is not None
    send(client, "POST", f"{path}/status", {"status": "active"}, 409)
    send(client, "POST", f"{path}/secret", None, 409)
    assert read(client, "api-clients?status=active") == []
    assert read(client, "api-clients?status=old", 400) == "invalid_request"


def test_webhooks_go_to_public_addresses_only(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    for url in (
        "http://hooks.riverside.example/x",
        "https://user:pw@hooks.riverside.example/",
        "https://127.0.0.1/",
        "https://2130706433/",
        "https://0x7f.0.0.1/",
        "https://[::1]/",
        "https://localhost/",
        "https://db.internal/",
        "https://hooks.riverside.example:8443/",
        "https://hooks.riverside.example./",
        "https://hooks.riverside.example/#x",
        "https://hooks.riverside.example\\@db.internal/",
        "https://hooks.riverside.example/a b",
        "nope",
    ):
        send(client, "POST", "webhook-subscriptions", {**HOOK, "url": url}, 422)
    send(client, "POST", "webhook-subscriptions", {**HOOK, "eventTypes": ["m18.payment.received"]}, 422)

    made = once(client, "webhook-subscriptions", HOOK, 201)
    [row] = read(client, "webhook-subscriptions")
    assert row["url"] == HOOK["url"] and row["maxAttempts"] == 5
    assert made["secret"] not in dump(stage7_db)
    with stage7_db.connect() as conn:
        sealed = cast(str, conn.scalar(text("SELECT signing_secret FROM webhook_subscriptions")))
    vault = cast(FastAPI, client.app).state.vault
    opened = asyncio.run(FieldCipher(vault).decrypt(f"tenant-{TENANT}-tenant-data", SIGNING_SECRET, sealed))
    assert opened == made["secret"]

    path = f"webhook-subscriptions/{row['id']}"
    new = once(client, f"{path}/secret", None, 200)
    assert new["id"] == row["id"] and new["secret"] != made["secret"]
    assert send(client, "POST", f"{path}/status", {"status": "paused"}, 200)["status"] == "paused"
    send(client, "POST", f"{path}/status", {"status": "disabled"}, 422)
    with stage7_db.begin() as conn:
        insert(
            conn,
            "webhook_deliveries",
            id="m75-del",
            tenant_id=TENANT,
            subscription_id=row["id"],
            event_id="evt-1",
            event_type="m17.roll.marked",
            attempt=1,
            status="pending",
            next_attempt_at=NOW,
            created_at=NOW,
        )
    assert [item["id"] for item in read(client, f"webhook-deliveries?subscriptionId={row['id']}")] == ["m75-del"]
    assert read(client, "webhook-deliveries?status=failed") == []
    assert read(client, "webhook-deliveries?subscriptionId=none", 404) == "not_found"
    send(client, "DELETE", path, None, 200)
    assert read(client, "webhook-deliveries") == [] and read(client, "webhook-subscriptions") == []


def test_services_and_their_syncs(client: TestClient, kc: FakeKeycloak, hub: Engine) -> None:
    owner(client, kc)
    assert [row["id"] for row in read(client, "integration-connections")] == ["m75-con-rv"]
    assert len(read(client, "integration-sync-jobs")) == 3
    [found] = read(client, "integration-mapping-sets")
    assert found["connectionId"] == "m75-con-rv" and len(found["mappings"]) == 1
    for path in ("integration-sync-jobs", "integration-mapping-sets", "integration-mapping-suggestions"):
        assert read(client, f"{path}?connectionId=m75-con-nb", 404) == "not_found"
    for path in ("integration-connections/m75-con-nb/disconnect", "integration-connections/none/disconnect"):
        send(client, "POST", path, None, 404)

    draft = send(client, "POST", "integration-connections", {"kind": "lti", "name": " Demo Learning "}, 201)
    assert (draft["status"], draft["name"], draft["providerKey"]) == ("draft", "Demo Learning", "unassigned")
    send(client, "POST", f"integration-connections/{draft['id']}/disconnect", None, 409)
    send(client, "DELETE", f"integration-connections/{draft['id']}", None, 200)
    send(client, "DELETE", "integration-connections/m75-con-rv", None, 409)
    gone = send(client, "POST", "integration-connections/m75-con-rv/disconnect", None, 200)
    assert gone["status"] == "disconnected" and gone["connectedAt"] is None
    states = {row["id"]: row["status"] for row in read(client, "integration-sync-jobs")}
    assert states == {"m75-job-rv-running": "cancelled", "m75-job-rv-succeeded": "succeeded"}
    send(client, "DELETE", "integration-connections/m75-con-rv", None, 200)
    assert read(client, "integration-sync-jobs") == [] and read(client, "integration-mapping-sets") == []
    with hub.connect() as conn:
        assert conn.scalar(text("SELECT count(*) FROM integration_sync_jobs")) == 3  # the other tenant's


def test_a_person_decides_once_and_no_match_changes(client: TestClient, kc: FakeKeycloak, hub: Engine) -> None:
    owner(client, kc)
    path = "integration-mapping-suggestions/m75-sug-rv-{}/decision"
    before = read(client, "integration-mapping-sets")
    send(client, "POST", path.format("free"), {"decision": "pending"}, 422)
    send(client, "POST", path.format("taken"), {"decision": "accepted"}, 409)
    row = send(client, "POST", path.format("free"), {"decision": "accepted"}, 200)
    with hub.connect() as conn:
        assert row["decidedByStaffProfileId"] == staff_of(conn)
    send(client, "POST", path.format("free"), {"decision": "dismissed"}, 409)
    send(client, "POST", path.format("same"), {"decision": "accepted"}, 409)
    send(client, "POST", path.format("same"), {"decision": "dismissed"}, 200)
    send(client, "POST", "integration-mapping-suggestions/m75-sug-nb-free/decision", {"decision": "accepted"}, 404)
    assert read(client, "integration-mapping-sets") == before
    assert len(read(client, "integration-mapping-suggestions?decision=pending")) == 1


def test_each_part_needs_its_own_right(client: TestClient, kc: FakeKeycloak, hub: Engine) -> None:
    owner(client, kc)
    with without(hub, "m75.apiclients.manage", "m75.webhooks.manage"):
        for path in ("api-clients", "api-client-scopes", "webhook-subscriptions", "webhook-deliveries"):
            assert read(client, path, 403) == "forbidden"
        send(client, "POST", "api-clients", CLIENT, 403)
        send(client, "POST", "webhook-subscriptions", HOOK, 403)
        assert read(client, "integration-connections")
    person(client, kc, "tom.walsh@riverside.example.edu")
    for path in ("integration-connections", "integration-mapping-suggestions", "api-clients"):
        assert read(client, path, 403) == "forbidden"


def test_the_database_holds_the_line(hub: Engine, test_db: DbUrls) -> None:
    app = create_engine(test_db.app_url)
    try:
        with app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', :t, true)"), {"t": TENANT})
            for table in ("integration_connections", "integration_sync_jobs", "integration_mapping_suggestions"):
                tenants = conn.scalars(text(f"SELECT DISTINCT tenant_id FROM {table}")).all()  # noqa: S608
                assert tenants == [TENANT], table
        with pytest.raises(DBAPIError), app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', :t, true)"), {"t": TENANT})
            conn.execute(text("UPDATE api_clients SET scopes = ARRAY['m01.institution.read']"))
    finally:
        app.dispose()
    with pytest.raises(IntegrityError), hub.begin() as conn:
        conn.execute(text("UPDATE integration_field_mappings SET connection_id = 'm75-con-nb' WHERE id = 'm75-map-rv'"))
