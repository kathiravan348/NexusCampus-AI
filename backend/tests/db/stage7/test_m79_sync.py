"""M79 between the campus and the main server (D301): what happens to changes and copies during an outage."""

import json
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER, SESSION_COOKIE
from nexus.core.vault import key_name
from nexus.modules.m79.hub import FIELD
from tests.db.stage7 import API, TENANT, audited, person, read, send, staff_of
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.edge_campus import NORTH, SOUTH, Campus, entry, record, run, sign_in_here, stored
from tests.db.stage7.edge_campus import campus as campus
from tests.db.stage7.test_m79 import TOM
from tests.fake_keycloak import FakeKeycloak


def test_an_outage_from_start_to_end(campus: Campus, client: TestClient, stage7_db: Engine) -> None:
    device = campus.device
    for path in ("me", "tenant", "gate-log?page=1&pageSize=20", "visitor-passes"):
        assert device.get(API + path).status_code == 200
    online = device.get(API + "me")
    assert "x-nexus-edge" not in online.headers

    campus.cut()
    kept = device.get(API + "me")
    assert kept.json() == online.json() and kept.headers["x-nexus-edge"] == "copy" and kept.headers["x-nexus-edge-at"]
    assert "max-age=604800" in kept.headers["set-cookie"].lower()
    asked = campus.line.asked
    assert device.get(API + "visitor-passes").status_code == 200 and campus.line.asked == asked
    for path in ("learners", "health-profiles", "visitor-passes?status=closed"):  # never opened, or never kept
        missing = device.get(API + path)
        assert missing.status_code == 503 and missing.headers["x-nexus-edge"] == "offline"

    body, key = entry(), str(uuid4())
    assert record(campus, body, key=key).headers["x-nexus-edge"] == "held"
    record(campus, body, key=key)
    assert campus.store.count()[0] == 1 and stored(stage7_db) == 0
    (first, *_) = device.get(API + "gate-log?page=1&pageSize=20").json()["items"]
    assert first["clientId"] == body["clientId"] and first["tenantId"] == TENANT
    assert device.post(API + "visitor-passes", json={}, headers={"Idempotency-Key": "k"}).status_code == 503

    campus.back()
    assert run(campus.link.once()) is True
    assert campus.store.count()[0] == 0 and stored(stage7_db) == 1
    with stage7_db.connect() as conn:
        assert stored(stage7_db, "recorded_by_staff_profile_id") == staff_of(conn)
    assert record(campus, body, 200, key=key).json()["clientId"] == body["clientId"]  # the device asks once more
    (node,) = read(client, "edge-nodes")
    assert node["status"] == "active" and {m["moduleId"] for m in node["servedModules"]} == {"M10", "M60"}
    (health,) = read(client, "edge-node-health")
    assert health["syncState"] == "in_sync" and health["outboxPending"] == 0 and health["lastSyncAt"]


def test_a_refused_change_waits_for_a_person(campus: Campus, client: TestClient, stage7_db: Engine) -> None:
    campus.device.get(API + "me")
    campus.cut()
    bad, good = entry(subjectKind="visitor", vehiclePlate=None, subjectRefId="nobody"), entry()
    record(campus, bad)
    record(campus, good)
    campus.back()
    assert run(campus.link.once()) is True and stored(stage7_db) == 1
    (clash,) = read(client, "edge-sync-conflicts")
    assert clash["operation"] == "gate.record" and clash["safetyRecord"] and clash["deviceId"] == "tablet-1"
    assert "nobody" not in json.dumps(clash)
    with stage7_db.connect() as conn:
        sealed = conn.scalar(text("SELECT held_write FROM edge_sync_conflicts"))
        assert "nobody" not in sealed and audited(conn, clash["id"]) == ["status", "heldWrite"]
    app: Any = client.app
    opened = run(app.state.field_cipher.decrypt(key_name(TENANT, "tenant_data"), FIELD, sealed)) if sealed else ""
    assert json.loads(opened)["body"]["clientId"] == bad["clientId"]
    send(client, "POST", f"edge-sync-conflicts/{clash['id']}/resolve", {"resolution": "keep_client"}, 409)


def test_each_person_has_their_own_copies(campus: Campus, client: TestClient, kc: FakeKeycloak) -> None:
    device = campus.device
    device.get(API + "gate-log")
    person(client, kc, TOM)
    sign_in_here(device, client)
    device.get(API + "me")
    campus.cut()
    assert device.get(API + "gate-log").status_code == 503
    device.cookies.clear()
    assert device.get(API + "me").status_code == 503
    sign_in_here(device, client)
    assert device.get(API + "me").status_code == 200
    assert device.post(API + "auth/logout").json() == {"logoutUrl": None}
    sign_in_here(device, client)
    assert device.get(API + "me").status_code == 503  # at once, although the main server did not hear it


def test_another_campus_stays_unseen(campus: Campus, client: TestClient, kc: FakeKeycloak) -> None:
    device = campus.device
    with_helen = {name: device.cookies[name] for name in (SESSION_COOKIE, CSRF_COOKIE)}
    device.get(API + "me")
    page = {"items": [entry(NORTH, id="g-1")], "page": 1, "pageSize": 20, "total": 1}
    person(client, kc, TOM)
    sign_in_here(device, client)
    device.get(API + "me")
    tom = campus.store.person(device.cookies[SESSION_COOKIE])
    assert tom is not None
    campus.store.keep(tom.owner, "/gate-log", "M60", {}, json.dumps(page).encode())
    campus.cut()
    device.cookies.clear()
    for name, value in with_helen.items():
        device.cookies.set(name, value, domain="testserver.local", path="/")
    device.headers[CSRF_HEADER] = with_helen[CSRF_COOKIE]
    north, south = entry(NORTH), entry(SOUTH)
    record(campus, south)
    record(campus, north)
    sign_in_here(device, client)
    listed = device.get(API + "gate-log").json()
    assert [row["clientId"] for row in listed["items"]] == [north["clientId"], page["items"][0]["clientId"]]  # type: ignore[index]
    assert listed["total"] == 2


def test_an_ended_sign_in(campus: Campus, client: TestClient, stage7_db: Engine) -> None:
    """What was recorded before the sign-in was ended still counts; what came later is for a person to decide."""
    campus.device.get(API + "gate-log")
    campus.cut()
    early, late = entry(), entry()
    record(campus, early)
    with stage7_db.begin() as conn:
        conn.execute(text("UPDATE sessions SET revoked_at = now() WHERE token_hash IS NOT NULL"))
    record(campus, late)
    campus.back()
    run(campus.link.once())
    assert stored(stage7_db, "client_id::text") == early["clientId"]
    assert campus.store.people() == [] and campus.store.served() == []
    with stage7_db.connect() as conn:
        assert conn.scalar(text("SELECT count(*) FROM edge_sync_conflicts")) == 1
        assert conn.scalar(text("SELECT count(*) FROM sessions s JOIN edge_passes p ON p.session_id = s.id "
                                "WHERE s.token_hash IS NOT NULL")) == 0  # fmt: skip


def test_a_stuck_change_does_not_hold_up_the_others(
    campus: Campus, stage7_db: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    from nexus.modules.m79 import hub

    campus.device.get(API + "me")
    campus.cut()
    stuck, fine = entry(), entry()
    record(campus, stuck)
    record(campus, fine)
    campus.back()
    normal = hub._apply

    async def breaks(request: Any, cookie: str, item: Any) -> tuple[int, Any]:
        return (500, None) if item.body["clientId"] == stuck["clientId"] else await normal(request, cookie, item)

    monkeypatch.setattr(hub, "_apply", breaks)
    assert run(campus.link.once()) is False
    assert stored(stage7_db, "client_id::text") == fine["clientId"] and campus.store.count()[0] == 1
    assert campus.link.health()["syncState"] == "failing"
    monkeypatch.undo()
    assert run(campus.link.once()) is True and stored(stage7_db) == 2


def test_a_change_that_needs_an_answer_is_never_held(campus: Campus) -> None:
    """A till sale that needs the allergy check (NEX-788): nobody here can answer it."""
    assert campus.device.get(API + "me").status_code == 200
    campus.cut()
    headers = {"Idempotency-Key": str(uuid4()), "X-Nexus-Online-Only": "1"}
    refused = campus.device.post(API + "pos-sales", json={"buyerKind": "learner"}, headers=headers)
    assert refused.status_code == 503 and refused.headers["x-nexus-edge"] == "offline"
    assert campus.store.count()[0] == 0
