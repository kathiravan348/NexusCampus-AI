"""M62 writes, sealed replay and risk-switch protection."""

import asyncio
import json
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from typing import Any, cast
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.idempotency import _purpose
from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.core.storage import FakeStore
from nexus.core.vault import key_name
from nexus.modules.m62 import files
from tests.db.auth_fixtures import sign_in
from tests.db.m60 import (
    API,
    MANAGER,
    TEACHER,
    TENANT_A,
    TENANT_B,
    grant_role_permission,
    revoke_role_permission,
    tenant_ids,
)
from tests.db.m60.test_visitor_writes import _post
from tests.db.m62.test_wellbeing import assert_point_constraints
from tests.db.m62.test_wellbeing import wellbeing_db as wellbeing_db
from tests.fake_keycloak import FakeKeycloak


def test_session_replay(client: TestClient, kc: FakeKeycloak, wellbeing_db: dict[str, Any]) -> None:
    sign_in(client, kc, **MANAGER)
    body = {
        "learnerId": wellbeing_db["ids"]["learner"],
        "startsAt": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "durationMinutes": 30,
        "mode": "in_person",
        "notes": "Fictional counselling note",
        "followUpOn": None,
    }
    _post(client, "counselling-sessions", body, 422, key=None, field="Idempotency-Key")
    with wellbeing_db["engine"].begin() as conn:
        before = set(conn.scalars(text("SELECT key FROM idempotency_keys WHERE tenant_id = 'ten-nb'")))
    key = str(uuid4())
    first = _post(client, "counselling-sessions", body, 201, key=key)
    again = _post(client, "counselling-sessions", body, 201, key=key)
    assert again.json() == first.json()
    assert again.headers["idempotent-replay"] == "true"
    assert _purpose("M62") == "field_health"
    with wellbeing_db["engine"].begin() as conn:
        rows = conn.execute(text("SELECT key, response FROM idempotency_keys WHERE tenant_id = 'ten-nb'")).all()
        new = [value for cache_key, value in rows if cache_key not in before]
        assert len(new) == 1 and isinstance(new[0], str) and new[0].startswith("v1:")
        assert body["notes"] not in new[0]
        notes = conn.scalar(text("SELECT notes FROM counselling_sessions"))
        assert notes.startswith("v1:") and body["notes"] not in notes
    assert client.get(API + "counselling-sessions").json()["items"] == [first.json()]
    path = f"counselling-sessions/{first.json()['id']}"
    changed = {"notes": "Fictional updated note", "followUpOn": "2027-01-02"}
    headers = {CSRF_HEADER: client.cookies[CSRF_COOKIE], "Idempotency-Key": str(uuid4())}
    response = client.patch(API + path, json=changed, headers=headers)
    assert response.status_code == 200
    assert response.json()["notes"] == changed["notes"]
    assert client.get(API + "counselling-sessions").json()["items"] == [response.json()]
    older = _post(
        client,
        "counselling-sessions",
        {**body, "startsAt": (datetime.now(UTC) - timedelta(days=1)).isoformat().replace("+00:00", "Z")},
        201,
    ).json()
    assert client.get(API + "counselling-sessions", params={"learnerId": body["learnerId"]}).json()["items"] == [
        response.json(),
        older,
    ]
    for statement in (
        "UPDATE counselling_sessions SET notes = 'plaintext'",
        "UPDATE counselling_sessions SET duration_minutes = 4",
        "UPDATE counselling_sessions SET duration_minutes = 181",
        "UPDATE counselling_sessions SET mode = 'bad'",
        "UPDATE counselling_sessions SET updated_at = created_at - interval '1 minute'",
    ):
        with pytest.raises(IntegrityError), wellbeing_db["engine"].begin() as conn:
            conn.execute(text(statement))
    with wellbeing_db["engine"].begin() as conn:
        grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m62.counselling.manage")
    try:
        sign_in(client, kc, **TEACHER)
        headers = {CSRF_HEADER: client.cookies[CSRF_COOKIE], "Idempotency-Key": str(uuid4())}
        assert client.patch(API + path, json={}, headers=headers).status_code == 403
    finally:
        with wellbeing_db["engine"].begin() as conn:
            revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m62.counselling.manage")


def test_risk_switch_replay(
    client: TestClient, kc: FakeKeycloak, wellbeing_db: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    sign_in(client, kc, **MANAGER)
    cipher: FieldCipher = cast(FastAPI, client.app).state.field_cipher
    reasons = ["Fictional attendance count"]
    sealed = asyncio.run(
        cipher.encrypt(key_name(TENANT_A, "field_health"), "risk_signals.reasons", json.dumps(reasons))
    )
    with wellbeing_db["engine"].begin() as conn:
        conn.execute(
            text("""
            INSERT INTO risk_signals (id, tenant_id, learner_id, ai_generated, level, reasons, decision, created_at)
            VALUES ('risk-test', 'ten-nb', :learner, true, 'watch', :reasons, 'pending', now())
        """),
            {"learner": wellbeing_db["ids"]["learner"], "reasons": sealed},
        )
    assert client.get(API + "risk-signals").json()["items"] == []
    key = str(uuid4())
    decision = {"decision": "dismissed"}
    _post(client, "risk-signals/risk-test/decide", decision, 404, key=key)

    store = FakeStore(cast(FastAPI, client.app).state.settings)
    monkeypatch.setattr(files, "object_store", lambda settings: store)
    content = b"Fictional PIA"
    upload = _post(
        client,
        "wellbeing-files/uploads",
        {
            "purpose": "pia",
            "contentType": "application/pdf",
            "sizeBytes": len(content),
            "sha256": sha256(content).hexdigest(),
        },
        201,
    ).json()
    store.put(TENANT_A, upload["upload"]["fields"]["key"], "application/pdf", content)
    _post(client, f"wellbeing-files/{upload['fileId']}/complete", {}, 200)
    opaque = client.put(
        API + "risk-signal-setting",
        json={"enabled": True, "piaFileId": "pia-test"},
        headers={CSRF_HEADER: client.cookies[CSRF_COOKIE], "Idempotency-Key": str(uuid4())},
    )
    assert opaque.status_code == 422 and opaque.json()["error"]["details"][0]["path"] == "piaFileId"

    def switch(enabled: bool) -> None:
        response = client.put(
            API + "risk-signal-setting",
            json={"enabled": enabled, "piaFileId": upload["fileId"] if enabled else None},
            headers={CSRF_HEADER: client.cookies[CSRF_COOKIE], "Idempotency-Key": str(uuid4())},
        )
        assert response.status_code == 200, response.text

    bad = client.put(
        API + "risk-signal-setting",
        json={"enabled": True, "piaFileId": None},
        headers={CSRF_HEADER: client.cookies[CSRF_COOKIE], "Idempotency-Key": str(uuid4())},
    )
    assert bad.status_code == 422 and bad.json()["error"]["details"][0]["path"] == "piaFileId"
    switch(True)
    assert client.get(API + "risk-signals").json()["items"][0]["reasons"] == reasons
    first = _post(client, "risk-signals/risk-test/decide", decision, 200, key=key)
    assert first.json()["decision"] == "dismissed"
    assert client.get(API + "risk-signals?decision=dismissed&level=watch").json()["items"] == [first.json()]
    assert client.get(API + "risk-signals?decision=pending").json()["items"] == []
    _post(client, "risk-signals/risk-test/decide", decision, 409, key=str(uuid4()))
    switch(False)
    again = _post(client, "risk-signals/risk-test/decide", decision, 404, key=key)
    assert "idempotent-replay" not in again.headers
    assert client.get(API + "risk-signals").json()["items"] == []
    for statement in (
        "UPDATE risk_signals SET ai_generated = false",
        "UPDATE risk_signals SET reasons = 'plaintext'",
        "UPDATE risk_signals SET level = 'bad'",
        "UPDATE risk_signals SET decision = 'bad'",
        "UPDATE risk_signals SET decision = 'pending'",
        "UPDATE risk_signals SET decided_by_staff_profile_id = NULL",
        "UPDATE risk_signals SET decided_at = NULL",
        "UPDATE risk_signals SET decided_at = created_at - interval '1 minute'",
        "UPDATE risk_signal_settings SET enabled = true, pia_file_id = NULL",
        "UPDATE risk_signal_settings SET pia_file_id = '/invalid'",
        "UPDATE risk_signal_settings SET changed_at = NULL",
    ):
        with pytest.raises(IntegrityError), wellbeing_db["engine"].begin() as conn:
            conn.execute(text(statement))


def test_point_and_incident(client: TestClient, kc: FakeKeycloak, wellbeing_db: dict[str, Any]) -> None:
    learner = wellbeing_db["ids"]["learner"]
    now = datetime.now(UTC).isoformat().replace("+00:00", "Z")
    sign_in(client, kc, **MANAGER)
    point = {
        "learnerId": learner,
        "kind": "positive",
        "category": "Participation",
        "points": 5,
        "awardedAt": now,
        "note": "Fictional point note",
        "clientId": str(uuid4()),
        "deviceId": None,
    }
    with wellbeing_db["engine"].begin() as conn:
        other = tenant_ids(conn, TENANT_B)
    _post(client, "behaviour-points", {**point, "learnerId": other["learner"]}, 404, key=None)
    awarded = _post(client, "behaviour-points", point, 201, key=None).json()
    assert _post(client, "behaviour-points", point, 200, key=None).json() == awarded
    _post(client, "behaviour-points", {**point, "points": -1}, 422, key=None, field="points")
    incident = {
        "learnerIds": [learner],
        "occurredAt": now,
        "place": "Fictional place",
        "severity": "high",
        "narrative": "Fictional narrative",
        "actionTaken": "Fictional action",
        "guardianNotifiedAt": None,
    }
    _post(client, "behaviour-incidents", incident, 422, field="guardianNotifiedAt")
    _post(
        client,
        "behaviour-incidents",
        {**incident, "guardianNotifiedAt": now, "learnerIds": [learner, other["learner"]]},
        404,
    )
    reported = _post(client, "behaviour-incidents", {**incident, "guardianNotifiedAt": now}, 201).json()
    assert client.get(API + f"behaviour-incidents/{reported['id']}").json() == reported
    assert client.get(API + f"behaviour-incidents?learnerId={learner}&severity=high").json()["items"] == [reported]
    assert client.get(API + f"behaviour-points?learnerId={learner}&kind=positive").json()["items"] == [awarded]
    earlier = (datetime.now(UTC) - timedelta(days=1)).isoformat().replace("+00:00", "Z")
    older_point = _post(
        client,
        "behaviour-points",
        {**point, "kind": "negative", "points": -1, "awardedAt": earlier, "clientId": str(uuid4())},
        201,
        key=None,
    ).json()
    assert client.get(API + "behaviour-points").json()["items"] == [awarded, older_point]
    assert client.get(API + "behaviour-points?kind=negative").json()["items"] == [older_point]
    older_incident = _post(
        client, "behaviour-incidents", {**incident, "severity": "low", "occurredAt": earlier}, 201
    ).json()
    assert client.get(API + "behaviour-incidents").json()["items"] == [reported, older_incident]
    with wellbeing_db["engine"].begin() as conn:
        assert all(value.startswith("v1:") for value in conn.scalars(text("SELECT note FROM behaviour_points")))
        assert all(
            value.startswith("v1:")
            for row in conn.execute(text("SELECT place, narrative, action_taken FROM behaviour_incidents"))
            for value in row
        )
    for statement in (
        "UPDATE behaviour_incidents SET severity = 'bad'",
        "UPDATE behaviour_incidents SET guardian_notified_at = NULL",
        "UPDATE behaviour_incidents SET place = 'plaintext'",
        "UPDATE behaviour_incidents SET narrative = 'plaintext'",
        "UPDATE behaviour_incidents SET action_taken = 'plaintext'",
        "UPDATE behaviour_incidents SET updated_at = created_at - interval '1 minute'",
        "UPDATE behaviour_incident_learners SET position = 20",
    ):
        with pytest.raises(IntegrityError), wellbeing_db["engine"].begin() as conn:
            conn.execute(text(statement))
    assert_point_constraints(wellbeing_db["engine"], awarded["id"])
    for statement in (
        "UPDATE behaviour_points SET note = NULL",
        "DELETE FROM behaviour_points",
    ):
        with pytest.raises(ProgrammingError, match="append-only"), wellbeing_db["engine"].begin() as conn:
            conn.execute(text(statement))
    sign_in(client, kc, **TEACHER)
    assert client.get(API + "behaviour-points").json()["items"] == []
    _post(client, "behaviour-points", point, 409, key=None)
    own = _post(client, "behaviour-points", {**point, "clientId": str(uuid4())}, 201, key=None).json()
    assert client.get(API + "behaviour-points").json()["items"] == [own]


def test_case_transitions(client: TestClient, kc: FakeKeycloak, wellbeing_db: dict[str, Any]) -> None:
    sign_in(client, kc, **MANAGER)
    body = {
        "learnerId": wellbeing_db["ids"]["learner"],
        "category": "other",
        "level": "concern",
        "externalReferenceLast4": None,
    }
    case = _post(client, "safeguarding-cases", body, 201).json()
    path = f"safeguarding-cases/{case['id']}"
    now = datetime.now(UTC).isoformat().replace("+00:00", "Z")
    entry = {"at": now, "kind": "action", "text": "Fictional chronology"}
    recorded = _post(client, path + "/chronology", entry, 201).json()
    earlier = (datetime.now(UTC) - timedelta(days=1)).isoformat().replace("+00:00", "Z")
    older = _post(client, path + "/chronology", {**entry, "at": earlier}, 201).json()
    assert client.get(API + path + "/chronology").json()["items"] == [older, recorded]
    assert client.get(API + path).json() == case
    assert client.get(API + "safeguarding-cases?status=open&level=concern").json()["items"] == [case]
    headers = {CSRF_HEADER: client.cookies[CSRF_COOKIE], "Idempotency-Key": str(uuid4())}
    bad = client.patch(API + path, json={"leadStaffProfileId": "missing"}, headers=headers)
    assert bad.status_code == 422
    closed = client.patch(API + path, json={"status": "closed"}, headers={**headers, "Idempotency-Key": str(uuid4())})
    assert closed.status_code == 200, closed.text
    assert closed.json()["closedAt"] is not None
    assert (
        client.patch(
            API + path, json={"level": "referral"}, headers={**headers, "Idempotency-Key": str(uuid4())}
        ).status_code
        == 409
    )
    _post(client, path + "/chronology", entry, 409)
    with wellbeing_db["engine"].begin() as conn:
        assert conn.scalar(text("SELECT text FROM safeguarding_chronology_entries")).startswith("v1:")
    for statement in (
        "UPDATE safeguarding_chronology_entries SET text = 'bad'",
        "DELETE FROM safeguarding_chronology_entries",
    ):
        with pytest.raises(ProgrammingError, match="append-only"), wellbeing_db["engine"].begin() as conn:
            conn.execute(text(statement))
    for kind, plain in (("bad", False), ("action", True)):
        with pytest.raises(IntegrityError), wellbeing_db["engine"].begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO safeguarding_chronology_entries
                        (id, tenant_id, case_id, at, kind, text, author_staff_profile_id)
                    SELECT :id, tenant_id, case_id, at, :kind,
                           CASE WHEN :plain THEN 'plaintext' ELSE text END, author_staff_profile_id
                    FROM safeguarding_chronology_entries WHERE id = :original
                    """),
                {"id": str(uuid4()), "kind": kind, "plain": plain, "original": recorded["id"]},
            )


def test_incident_escalation(client: TestClient, kc: FakeKeycloak, wellbeing_db: dict[str, Any]) -> None:
    sign_in(client, kc, **MANAGER)
    learner = wellbeing_db["ids"]["learner"]
    incident = _post(
        client,
        "behaviour-incidents",
        {
            "learnerIds": [learner],
            "occurredAt": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
            "place": "Fictional place",
            "severity": "low",
            "narrative": "Private escalation narrative",
            "actionTaken": None,
            "guardianNotifiedAt": None,
        },
        201,
    ).json()
    path = f"behaviour-incidents/{incident['id']}/escalate"
    body = {"learnerId": learner, "category": "other", "level": "concern", "externalReferenceLast4": None}
    _post(client, path, body, 422, key=None, field="Idempotency-Key")
    _post(client, path, {**body, "learnerId": "missing"}, 422, field="learnerId")
    with wellbeing_db["engine"].begin() as conn:
        conn.execute(
            text("UPDATE behaviour_incidents SET escalated_case_id = NULL WHERE id = :id"),
            {"id": incident["id"]},
        )
        conn.execute(
            text("""
                INSERT INTO behaviour_incidents (id, tenant_id, occurred_at, place, severity, narrative,
                    reported_by_staff_profile_id, created_at, updated_at)
                SELECT 'foreign-incident', CAST(:tenant AS varchar), occurred_at, place, severity, narrative,
                    (SELECT id FROM role_profiles WHERE tenant_id = :tenant AND kind = 'staff' LIMIT 1),
                    created_at, updated_at FROM behaviour_incidents WHERE id = :id
            """),
            {"tenant": TENANT_B, "id": incident["id"]},
        )
    with pytest.raises(ProgrammingError, match="escalation is permanent"), wellbeing_db["engine"].begin() as conn:
        conn.execute(text("SET LOCAL ROLE nexus_app"))
        conn.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": TENANT_A})
        conn.execute(
            text("UPDATE behaviour_incidents SET escalated_case_id = NULL WHERE id = :id"),
            {"id": incident["id"]},
        )
    _post(client, "behaviour-incidents/foreign-incident/escalate", body, 404)
    sign_in(client, kc, **TEACHER)
    _post(client, path, body, 403)
    with wellbeing_db["engine"].begin() as conn:
        grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m62.behaviour.read")
        revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m62.behaviour.record")
    try:
        sign_in(client, kc, **TEACHER)
        _post(client, path, body, 403)
    finally:
        with wellbeing_db["engine"].begin() as conn:
            revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m62.behaviour.read")
            grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m62.behaviour.record")
    sign_in(client, kc, **MANAGER)
    key = str(uuid4())
    case = _post(client, path, body, 201, key=key).json()
    assert case["leadStaffProfileId"] == incident["reportedByStaffProfileId"]
    assert case["status"] == "open" and "narrative" not in case
    assert _post(client, path, body, 201, key=key).json() == case
    _post(client, path, body, 409)
    assert client.get(API + f"behaviour-incidents/{incident['id']}").json()["escalatedCaseId"] == case["id"]
    with wellbeing_db["engine"].begin() as conn:
        assert conn.scalar(text("SELECT count(*) FROM safeguarding_cases")) == 1
        assert (
            conn.scalar(
                text("SELECT escalated_case_id FROM behaviour_incidents WHERE id = :id"),
                {"id": incident["id"]},
            )
            == case["id"]
        )
    other = _post(client, "safeguarding-cases", body, 201).json()
    for replacement in (None, other["id"]):
        with pytest.raises(ProgrammingError, match="escalation is permanent"), wellbeing_db["engine"].begin() as conn:
            conn.execute(
                text("UPDATE behaviour_incidents SET escalated_case_id = :case WHERE id = :id"),
                {"case": replacement, "id": incident["id"]},
            )
        with pytest.raises(ProgrammingError, match="escalation is permanent"), wellbeing_db["engine"].begin() as conn:
            conn.execute(text("SET LOCAL ROLE nexus_app"))
            conn.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": TENANT_A})
            conn.execute(
                text("UPDATE behaviour_incidents SET escalated_case_id = :case WHERE id = :id"),
                {"case": replacement, "id": incident["id"]},
            )
    with wellbeing_db["engine"].begin() as conn:
        assert not conn.scalar(
            text("SELECT has_column_privilege('nexus_app', 'behaviour_incidents', 'narrative', 'UPDATE')")
        )
        audits = list(conn.scalars(text("SELECT to_jsonb(audit_events)::text FROM audit_events")))
        assert audits
        assert all("Private escalation narrative" not in audit for audit in audits)
