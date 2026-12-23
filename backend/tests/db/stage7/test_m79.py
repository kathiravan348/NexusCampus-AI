"""M79 campus servers (D276, D300): a code shown once, two people, and records a campus server cannot replace."""

import asyncio
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from nexus.modules.m79.jobs import watch_all
from nexus.settings import get_settings
from tests.db.conftest import DbUrls
from tests.db.stage7 import API, OTHER, TENANT, audited, insert, owner, person, read, send, staff_of
from tests.db.stage7 import stage7_db as stage7_db
from tests.fake_keycloak import FakeKeycloak

NAMES = {"name": "Hostel server", "siteLabel": "Hostel, ground floor"}
AT = datetime(2026, 12, 1, 9, tzinfo=UTC)
TOM = "tom.walsh@riverside.example.edu"


def node(engine: Engine, row_id: str, tenant: str = TENANT, status: str = "active", **more: object) -> str:
    joined = {} if status == "enrolling" else {"enrolled_at": AT, "last_seen_at": datetime.now(UTC)}
    with engine.begin() as conn:
        insert(conn, "edge_nodes", id=row_id, tenant_id=tenant, name="Gate", site_label="Main gate", status=status,
               software_version="7.0.0", created_at=AT, **joined, **more)  # fmt: skip
    return row_id


def health(engine: Engine, node_id: str, waiting: int) -> None:
    with engine.begin() as conn:
        insert(conn, "edge_health", node_id=node_id, tenant_id=TENANT, reported_at=AT, cpu_percent=12.5,
               disk_free_percent=80, outbox_pending=waiting, oldest_pending_at=AT if waiting else None,
               sync_state="behind" if waiting else "in_sync")  # fmt: skip


def clash(engine: Engine, row_id: str, node_id: str, tenant: str = TENANT, safety: bool = False,
          rule: str = "lww-audited") -> str:  # fmt: skip
    with engine.begin() as conn:
        insert(conn, "edge_sync_conflicts", id=row_id, tenant_id=tenant, node_id=node_id, device_id="dev-1",
               module_id="M60", operation="gate.record", merge_rule=rule, summary_key="m79.conflict.gateRecorded",
               client_version=1, server_version=2, safety_record=safety, status="open", created_at=AT)  # fmt: skip
    return row_id


def decide(client: TestClient, row_id: str, expected: int, **body: str) -> Any:
    return send(client, "POST", f"edge-enrolments/{row_id}/decision", body or {"decision": "approve"}, expected)


def test_a_code_is_shown_once(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    head = {"Idempotency-Key": str(uuid4())}
    first = client.post(API + "edge-nodes", json=NAMES, headers=head)
    assert first.status_code == 201
    made = first.json()
    code, node_id = made["code"], made["nodeId"]
    assert client.post(API + "edge-nodes", json=NAMES, headers=head).status_code == 409
    (row,) = read(client, f"edge-enrolments?nodeId={node_id}")
    assert row["codeHint"] == code[-4:] and row["status"] == "pending"
    with stage7_db.connect() as conn:
        for table in ("edge_enrolments", "edge_nodes", "idempotency_keys", "audit_events", "domain_events_outbox"):
            assert code not in str(conn.execute(text(f"SELECT * FROM {table}")).all())  # noqa: S608
        assert audited(conn, node_id) == ["name", "siteLabel", "enrolment"]
    (listed,) = read(client, "edge-nodes?status=enrolling")
    assert listed["encryptionAtRest"] is True and listed["enrolledAt"] is None
    send(client, "POST", "edge-nodes", {**NAMES, "status": "active"}, 422)
    send(client, "POST", "edge-nodes", {**NAMES, "name": " "}, 422)

    second = send(client, "POST", f"edge-nodes/{node_id}/code", None, 201)
    assert second["code"] != code
    states = {row["codeHint"]: row["status"] for row in read(client, "edge-enrolments")}
    assert states == {code[-4:]: "expired", second["code"][-4:]: "pending"}
    decide(client, row["id"], 409)
    send(client, "POST", f"edge-nodes/{node_id}/retire", {"loseWaiting": True}, 409)
    send(client, "DELETE", f"edge-nodes/{node_id}", None, 200)
    assert read(client, "edge-enrolments") == [] and read(client, "edge-nodes") == []


def test_a_second_person_decides(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    node_id = send(client, "POST", "edge-nodes", NAMES, 201)["nodeId"]
    (row,) = read(client, "edge-enrolments?status=pending")
    decide(client, row["id"], 409)
    decide(client, row["id"], 409, decision="reject", reason="No")
    with stage7_db.begin() as conn:
        with pytest.raises(IntegrityError, match="two_people"), conn.begin_nested():
            conn.execute(
                text(
                    "UPDATE edge_enrolments SET status = 'approved', decided_at = now(), "
                    "approved_by_staff_profile_id = requested_by_staff_profile_id"
                )
            )
        conn.execute(text("UPDATE edge_enrolments SET requested_by_staff_profile_id = :s"), {"s": staff_of(conn, TOM)})
    decide(client, row["id"], 422, decision="reject", reason=" ")
    decide(client, row["id"], 422, decision="approve", reason="x")
    assert decide(client, row["id"], 200)["status"] == "approved"
    (joined,) = read(client, "edge-nodes")
    assert joined["status"] == "offline" and joined["enrolledAt"] and joined["lastSeenAt"] is None
    decide(client, row["id"], 409)
    send(client, "POST", f"edge-nodes/{node_id}/code", None, 409)
    send(client, "DELETE", f"edge-nodes/{node_id}", None, 409)


def test_codes_run_out_and_silence_is_noticed(
    client: TestClient, kc: FakeKeycloak, stage7_db: Engine, test_db: DbUrls
) -> None:
    owner(client, kc)
    send(client, "POST", "edge-nodes", NAMES, 201)
    node(stage7_db, "edg-here")
    node(stage7_db, "edg-gone")
    with stage7_db.begin() as conn:
        conn.execute(text("UPDATE edge_nodes SET last_seen_at = now() - interval '6 minutes' WHERE id = 'edg-gone'"))
        conn.execute(
            text(
                "UPDATE edge_enrolments SET created_at = created_at - interval '2 days', "
                "expires_at = expires_at - interval '2 days', requested_by_staff_profile_id = :s"
            ),
            {"s": staff_of(conn, TOM)},
        )
    (row,) = read(client, "edge-enrolments")
    decide(client, row["id"], 409)  # before the job has seen it

    async def work() -> int:
        engine = create_async_engine(test_db.app_url)
        try:
            return await watch_all(
                async_sessionmaker(engine, expire_on_commit=False), get_settings(), datetime.now(UTC)
            )
        finally:
            await engine.dispose()

    assert asyncio.run(work(), loop_factory=asyncio.SelectorEventLoop) == 2
    assert [row["status"] for row in read(client, "edge-enrolments")] == ["expired"]
    assert {row["id"] for row in read(client, "edge-nodes?status=offline")} == {"edg-gone"}


def test_retiring_asks_while_changes_wait(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    health(stage7_db, node(stage7_db, "edg-1"), 5)
    health(stage7_db, node(stage7_db, "edg-2"), 0)
    assert [row["nodeId"] for row in read(client, "edge-node-health?syncState=behind")] == ["edg-1"]
    assert read(client, "edge-node-health?nodeId=edg-2")[0]["cpuPercent"] == 12.5
    send(client, "POST", "edge-nodes/edg-1/retire", {"loseWaiting": False}, 409)
    send(client, "POST", "edge-nodes/edg-1/retire", {"loseWaiting": "yes"}, 422)
    assert send(client, "POST", "edge-nodes/edg-1/retire", {"loseWaiting": True}, 200)["status"] == "retired"
    send(client, "POST", "edge-nodes/edg-2/retire", {"loseWaiting": False}, 200)
    send(client, "PATCH", "edge-nodes/edg-2", NAMES, 409)


def test_a_campus_server_never_replaces_a_safety_record(
    client: TestClient, kc: FakeKeycloak, stage7_db: Engine
) -> None:
    owner(client, kc)
    gate = node(stage7_db, "edg-1")
    clash(stage7_db, "esc-safe", gate, safety=True)
    clash(stage7_db, "esc-log", gate, rule="append-only")
    clash(stage7_db, "esc-free", gate)
    for row_id in ("esc-safe", "esc-log"):
        send(client, "POST", f"edge-sync-conflicts/{row_id}/resolve", {"resolution": "keep_client"}, 409)
        with stage7_db.begin() as conn, pytest.raises(IntegrityError, match="protected"), conn.begin_nested():
            stmt = "UPDATE edge_sync_conflicts SET status = 'resolved', resolution = 'keep_client', resolved_at = now()"
            conn.execute(text(stmt + " WHERE id = :i"), {"i": row_id})
        send(client, "POST", f"edge-sync-conflicts/{row_id}/resolve", {"resolution": "keep_server"}, 200)
    path = "edge-sync-conflicts/esc-free/resolve"
    send(client, "POST", path, {"resolution": "merged"}, 422)
    assert send(client, "POST", path, {"resolution": "keep_client"}, 200)["resolution"] == "keep_client"
    send(client, "POST", path, {"resolution": "keep_server"}, 409)
    assert read(client, "edge-sync-conflicts?status=open") == []


def test_other_tenants_and_missing_rights(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    node(stage7_db, "edg-nb", OTHER)
    clash(stage7_db, "esc-nb", "edg-nb", OTHER)
    owner(client, kc)
    assert read(client, "edge-nodes") == [] and read(client, "edge-sync-conflicts") == []
    read(client, "edge-node-health?nodeId=edg-nb", 404)
    read(client, "edge-nodes?status=broken", 400)
    send(client, "PATCH", "edge-nodes/edg-nb", NAMES, 404)
    send(client, "POST", "edge-nodes/edg-nb/retire", {"loseWaiting": True}, 404)
    send(client, "POST", "edge-sync-conflicts/esc-nb/resolve", {"resolution": "keep_server"}, 404)
    node(stage7_db, "edg-1")
    person(client, kc, TOM)
    for path in ("edge-nodes", "edge-node-health", "edge-enrolments", "edge-sync-conflicts"):
        read(client, path, 403)
    send(client, "POST", "edge-nodes", NAMES, 403)
    send(client, "DELETE", "edge-nodes/edg-1", None, 403)
