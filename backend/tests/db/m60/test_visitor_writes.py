"""Real PostgreSQL tests for M60 writes, transitions, idempotency, L3 gate replay and sealing (NEX-607)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import Engine, text
from sqlalchemy.exc import ProgrammingError

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m60 import (
    API,
    GUARDIAN,
    MANAGER,
    OTHER_STAFF,
    TEACHER,
    TENANT_A,
    grant_role_permission,
    revoke_role_permission,
)
from tests.db.m60.test_visitors import visitors_db as visitors_db
from tests.fake_keycloak import FakeKeycloak


def _post(
    client: TestClient,
    path: str,
    data: object,
    status: int,
    *,
    key: str | None = "",
    field: str = "",
) -> Response:
    headers = {CSRF_HEADER: client.cookies[CSRF_COOKIE]}
    if key is not None:
        headers["Idempotency-Key"] = key or str(uuid4())
    response = client.post(API + path, json=data, headers=headers)
    assert response.status_code == status, response.text
    if field:
        assert [d["path"] for d in response.json()["error"]["details"]] == [field]
    return response


def test_visitor_pass_create_replay_and_transitions(
    client: TestClient, kc: FakeKeycloak, visitors_db: dict[str, Any]
) -> None:
    ids_a = visitors_db["ids_a"]
    ids_b = visitors_db["ids_b"]
    rows_b = visitors_db["rows_b"]
    engine: Engine = visitors_db["engine"]

    now = datetime.now(UTC)
    payload = {
        "campusId": ids_a["campus"],
        "visitorName": "  Priya Visitor  ",
        "visitorPhone": "+919876543210",
        "organisation": "Beta Ltd",
        "kind": "guest",
        "purpose": "Meeting",
        "hostStaffProfileId": ids_a["staff1"],
        "expectedFrom": now.isoformat().replace("+00:00", "Z"),
        "expectedTo": (now + timedelta(hours=3)).isoformat().replace("+00:00", "Z"),
    }

    sign_in(client, kc, **MANAGER)

    # Missing Idempotency-Key -> 400
    _post(client, "visitor-passes", payload, 400, key=None)

    # Cross-tenant campusId -> 422
    _post(client, "visitor-passes", {**payload, "campusId": ids_b["campus"]}, 422, field="campusId")

    # Create with idempotency key; replay returns same id without duplicate row
    idem = str(uuid4())
    created = _post(client, "visitor-passes", payload, 201, key=idem).json()
    pass_id = created["id"]
    assert created["status"] == "pre_registered"
    assert created["visitorName"] == "Priya Visitor"

    replayed = _post(client, "visitor-passes", payload, 201, key=idem).json()
    assert replayed["id"] == pass_id

    # Cross-tenant pass id -> 404
    _post(client, f"visitor-passes/{rows_b['pass_pre']}/cancel", {}, 404)

    # Check-in -> check-out
    checked_in = _post(
        client,
        f"visitor-passes/{pass_id}/check-in",
        {"idDocumentKind": "passport", "idDocumentLast4": "9876", "badgeNumber": "B-12"},
        200,
    ).json()
    assert checked_in["status"] == "checked_in"
    assert checked_in["idDocumentLast4"] == "9876"

    # Cannot check-in again or cancel after check-in -> 409
    _post(
        client,
        f"visitor-passes/{pass_id}/check-in",
        {"idDocumentKind": None, "idDocumentLast4": None, "badgeNumber": None},
        409,
    )
    _post(client, f"visitor-passes/{pass_id}/cancel", {}, 409)

    checked_out = _post(client, f"visitor-passes/{pass_id}/check-out", {}, 200).json()
    assert checked_out["status"] == "checked_out"
    assert checked_out["checkedOutAt"] is not None

    # Create another pass and deny it; verify deniedReason is sealed in DB and read back decrypted
    denied_pass = _post(client, "visitor-passes", payload, 201).json()["id"]
    denied_text = "Unscheduled after-hours entry"
    denied_res = _post(client, f"visitor-passes/{denied_pass}/deny", {"reason": denied_text}, 200).json()
    assert denied_res["status"] == "denied"
    assert denied_res["deniedReason"] == denied_text
    assert denied_res["deniedAt"] == denied_res["updatedAt"]

    with engine.connect() as conn:
        raw = conn.scalar(text("SELECT denied_reason FROM visitor_passes WHERE id = :id"), {"id": denied_pass})
        assert raw and raw.startswith("v1:") and denied_text not in raw
        audit_text = conn.scalar(
            text("SELECT changes::text FROM audit_events WHERE action = 'm60.visitorPass.denied' AND target_id = :id"),
            {"id": denied_pass},
        )
        assert audit_text and denied_text not in audit_text

    assert client.get(f"{API}visitor-passes/{denied_pass}").json()["deniedReason"] == denied_text

    with pytest.raises(ProgrammingError, match="permission denied"), engine.begin() as conn:
        conn.execute(text("SET LOCAL ROLE nexus_app"))
        conn.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": TENANT_A})
        conn.execute(text("UPDATE visitor_passes SET visitor_name = visitor_name WHERE id = :id"), {"id": pass_id})


def test_gate_log_l3_replay_and_correction(client: TestClient, kc: FakeKeycloak, visitors_db: dict[str, Any]) -> None:
    ids_a = visitors_db["ids_a"]
    rows_a = visitors_db["rows_a"]
    engine: Engine = visitors_db["engine"]

    with engine.begin() as conn:
        grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m60.gate.record")
    try:
        sign_in(client, kc, **MANAGER)
        cid = str(uuid4())
        entry_at = (datetime.now(UTC) - timedelta(minutes=1)).isoformat().replace("+00:00", "Z")
        body = {
            "campusId": ids_a["campus"],
            "gateId": "north-gate",
            "at": entry_at,
            "direction": "in",
            "subjectKind": "visitor",
            "subjectRefId": rows_a["pass_pre"],
            "vehiclePlate": None,
            "method": "badge",
            "correctsEntryId": None,
            "clientId": cid,
            "deviceId": "tablet-1",
        }

        # No Idempotency-Key required for gate-log
        created = _post(client, "gate-log", body, 201, key=None).json()
        assert created["clientId"] == cid

        # Same recorder retries same clientId -> 200 stored entry
        replayed = _post(client, "gate-log", body, 200, key=None).json()
        assert replayed == created
        _post(client, "gate-log", {**body, "deviceId": "tablet-2"}, 409, key=None)
        _post(client, "gate-log", {**body, "deviceId": None}, 409, key=None)
        assert _post(client, "gate-log", body, 200, key=None).json() == created
        no_device = {**body, "clientId": str(uuid4()), "deviceId": None}
        saved = _post(client, "gate-log", no_device, 201, key=None).json()
        assert _post(client, "gate-log", no_device, 200, key=None).json() == saved
        _post(client, "gate-log", {**no_device, "deviceId": "tablet-1"}, 409, key=None)

        # Future > 5 min -> 422
        future = (datetime.now(UTC) + timedelta(minutes=10)).isoformat().replace("+00:00", "Z")
        _post(client, "gate-log", {**body, "clientId": str(uuid4()), "at": future}, 422, key=None, field="at")

        # Correction succeeds once, second correction -> 409
        corr_body = {
            **body,
            "clientId": str(uuid4()),
            "direction": "out",
            "correctsEntryId": created["id"],
        }
        _post(client, "gate-log", corr_body, 201, key=None)
        _post(client, "gate-log", {**corr_body, "clientId": str(uuid4())}, 409, key=None)

        # Different recorder retrying same clientId -> 409
        sign_in(client, kc, **OTHER_STAFF)
        _post(client, "gate-log", body, 409, key=None)
    finally:
        with engine.begin() as conn:
            revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m60.gate.record")


def test_restrictions_create_end_and_write_rbac(
    client: TestClient, kc: FakeKeycloak, visitors_db: dict[str, Any]
) -> None:
    ids_a = visitors_db["ids_a"]
    ids_b = visitors_db["ids_b"]
    engine: Engine = visitors_db["engine"]

    # Teacher with read-only -> 403 on writes
    with engine.begin() as conn:
        grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m60.visitor.read")
    try:
        sign_in(client, kc, **TEACHER)
        _post(
            client,
            "gate-restrictions",
            {
                "kind": "deny_entry",
                "subjectName": "Denied One",
                "learnerId": None,
                "note": "Should fail",
                "activeFrom": "2026-12-01",
                "activeTo": None,
            },
            403,
        )
    finally:
        with engine.begin() as conn:
            revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m60.visitor.read")

    # Guardian -> 403 on writes
    sign_in(client, kc, **GUARDIAN)
    _post(client, "visitor-passes", {}, 403)

    # Manager creates and ends a restriction
    sign_in(client, kc, **MANAGER)
    note_text = "Custody order reference 44-B"
    body = {
        "kind": "custody_limit",
        "subjectName": "Jordan Relative",
        "learnerId": ids_a["learner"],
        "note": note_text,
        "activeFrom": "2026-12-01",
        "activeTo": None,
    }
    _post(client, "gate-restrictions", {**body, "learnerId": ids_b["learner"]}, 422, field="learnerId")

    created = _post(client, "gate-restrictions", body, 201).json()
    rid = created["id"]
    assert created["note"] == note_text

    with engine.connect() as conn:
        raw_note = conn.scalar(text("SELECT note FROM gate_restrictions WHERE id = :id"), {"id": rid})
        assert raw_note and raw_note.startswith("v1:") and note_text not in raw_note

    # End before activeFrom -> 422
    _post(client, f"gate-restrictions/{rid}/end", {"activeTo": "2026-11-30"}, 422, field="activeTo")

    # End validly -> 200
    ended = _post(client, f"gate-restrictions/{rid}/end", {"activeTo": "2026-12-31"}, 200).json()
    assert ended["activeTo"] == "2026-12-31"
    assert ended["note"] == note_text

    # Trying to extend or keep same activeTo -> 409
    _post(client, f"gate-restrictions/{rid}/end", {"activeTo": "2026-12-31"}, 409)
    _post(client, f"gate-restrictions/{rid}/end", {"activeTo": "2027-01-10"}, 409)
