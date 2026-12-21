"""M61 signed health file lifecycle."""

from datetime import UTC, datetime, timedelta
from hashlib import sha256
from typing import Any, cast
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text

from nexus.core.storage import FakeStore
from nexus.modules.m61 import files
from tests.db.auth_fixtures import sign_in
from tests.db.m60 import API, GUARDIAN, MANAGER, TEACHER, TENANT_A, grant_role_permission, revoke_role_permission
from tests.db.m60.test_visitor_writes import _post
from tests.db.m61.test_health import health_db as health_db
from tests.fake_keycloak import FakeKeycloak


def test_upload(
    client: TestClient, kc: FakeKeycloak, health_db: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    store = FakeStore(cast(FastAPI, client.app).state.settings)
    monkeypatch.setattr(files, "object_store", lambda settings: store)
    sign_in(client, kc, **MANAGER)
    content = b"test attachment"
    data = {
        "purpose": "allergy_plan",
        "learnerId": health_db["ids"]["learner"],
        "contentType": "application/pdf",
        "sizeBytes": len(content),
        "sha256": sha256(content).hexdigest(),
    }
    _post(client, "health-files/uploads", data, 422, key=None, field="Idempotency-Key")
    key = str(uuid4())
    upload = _post(client, "health-files/uploads", data, 201, key=key).json()
    _post(client, "health-files/uploads", {**data, "sizeBytes": len(content) + 1}, 409, key=key)
    file_id = upload["fileId"]
    assert client.get(API + f"health-files/{file_id}/file").status_code == 404
    _post(client, f"health-files/{file_id}/complete", {}, 409)
    store.put("ten-nb", upload["upload"]["fields"]["key"], "application/pdf", b"wrong")
    _post(client, f"health-files/{file_id}/complete", {}, 422)
    store.put("ten-nb", upload["upload"]["fields"]["key"], "application/pdf", content)
    _post(client, f"health-files/{file_id}/complete", {}, 200)
    result = client.get(API + f"health-files/{file_id}/file")
    assert result.status_code == 200, result.text
    assert result.headers["Cache-Control"] == "no-store"

    plan = {
        "learnerId": data["learnerId"],
        "allergen": "Test allergen",
        "allergenTags": [],
        "severity": "anaphylaxis",
        "reaction": None,
        "emergencyPlanFileId": file_id,
    }
    evidence = _post(client, "health-files/uploads", {**data, "purpose": "immunisation_evidence"}, 201).json()
    store.put("ten-nb", evidence["upload"]["fields"]["key"], "application/pdf", content)
    _post(client, f"health-files/{evidence['fileId']}/complete", {}, 200)
    _post(client, "allergies", {**plan, "emergencyPlanFileId": evidence["fileId"]}, 422, field="emergencyPlanFileId")
    _post(client, "allergies", plan, 201)
    second = _post(client, "health-files/uploads", data, 201).json()
    unreferenced = second["fileId"]
    store.put("ten-nb", second["upload"]["fields"]["key"], "application/pdf", content)
    _post(client, f"health-files/{unreferenced}/complete", {}, 200)
    assert client.get(API + "health-files/missing/file").status_code == 404
    for permission, referenced_status, unreferenced_status in (
        ("m61.health.read", 200, 403),
        ("m61.health.record", 403, 200),
    ):
        with health_db["engine"].begin() as conn:
            grant_role_permission(conn, TENANT_A, "role-nb-teacher", permission)
        try:
            sign_in(client, kc, **TEACHER)
            assert client.get(API + f"health-files/{file_id}/file").status_code == referenced_status
            assert client.get(API + f"health-files/{unreferenced}/file").status_code == unreferenced_status
            assert client.get(API + "health-files/missing/file").status_code == 404
        finally:
            with health_db["engine"].begin() as conn:
                revoke_role_permission(conn, TENANT_A, "role-nb-teacher", permission)
    with health_db["engine"].begin() as conn:
        grant_role_permission(conn, TENANT_A, "role-nb-guardian", "m61.health.read")
    try:
        sign_in(client, kc, **GUARDIAN)
        assert client.get(API + f"health-files/{file_id}/file").status_code == 403
    finally:
        with health_db["engine"].begin() as conn:
            revoke_role_permission(conn, TENANT_A, "role-nb-guardian", "m61.health.read")


def test_medication_consent(
    client: TestClient,
    kc: FakeKeycloak,
    health_db: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    store = FakeStore(cast(FastAPI, client.app).state.settings)
    monkeypatch.setattr(files, "object_store", lambda settings: store)
    sign_in(client, kc, **MANAGER)
    with health_db["engine"].begin() as conn:
        zone = conn.scalar(text("SELECT time_zone FROM institutions WHERE tenant_id = 'ten-nb' ORDER BY id LIMIT 1"))
    now = datetime.now(UTC)
    today = now.astimezone(ZoneInfo(zone)).date()
    content = b"test medication consent"
    upload_input = {
        "purpose": "medication_consent",
        "learnerId": health_db["ids"]["learner"],
        "contentType": "application/pdf",
        "sizeBytes": len(content),
        "sha256": sha256(content).hexdigest(),
    }
    upload = _post(client, "health-files/uploads", upload_input, 201).json()
    body = {
        "learnerId": upload_input["learnerId"],
        "name": "Private medicine",
        "dose": "Private dose",
        "route": "oral",
        "schedule": "daily",
        "instructions": "Private instructions",
        "startsOn": today.isoformat(),
        "endsOn": None,
        "consentFileId": upload["fileId"],
        "storedAt": "Private cabinet",
    }
    _post(client, "medication-orders", body, 422, field="consentFileId")
    _post(client, "medication-orders", {**body, "consentFileId": "missing"}, 422, field="consentFileId")
    store.put("ten-nb", upload["upload"]["fields"]["key"], "application/pdf", content)
    _post(client, f"health-files/{upload['fileId']}/complete", {}, 200)
    wrong = _post(client, "health-files/uploads", {**upload_input, "purpose": "allergy_plan"}, 201).json()
    store.put("ten-nb", wrong["upload"]["fields"]["key"], "application/pdf", content)
    _post(client, f"health-files/{wrong['fileId']}/complete", {}, 200)
    _post(client, "medication-orders", {**body, "consentFileId": wrong["fileId"]}, 422, field="consentFileId")
    _post(client, "medication-orders", {**body, "learnerId": "missing"}, 404)
    _post(
        client,
        "medication-orders",
        {**body, "startsOn": (today - timedelta(days=8)).isoformat()},
        422,
        field="startsOn",
    )
    row = _post(client, "medication-orders", body, 201).json()
    assert row["name"] == body["name"]
    end = f"medication-orders/{row['id']}/end"
    _post(client, end, {"endsOn": today.isoformat()}, 200)
    _post(client, end, {"endsOn": (today + timedelta(days=1)).isoformat()}, 422, field="endsOn")
    dose = {
        "orderId": row["id"],
        "givenAt": now.isoformat().replace("+00:00", "Z"),
        "outcome": "given",
        "note": None,
        "clientId": str(uuid4()),
        "deviceId": None,
    }
    _post(client, "medication-administrations", dose, 201, key=None)
    _post(
        client,
        "medication-administrations",
        {**dose, "clientId": str(uuid4()), "givenAt": (now + timedelta(days=1)).isoformat().replace("+00:00", "Z")},
        422,
        key=None,
        field="givenAt",
    )
    with health_db["engine"].begin() as conn:
        sealed = conn.execute(
            text("SELECT name, dose, instructions, stored_at FROM medication_orders WHERE id = :id"),
            {"id": row["id"]},
        ).one()
        assert all(value.startswith("v1:") for value in sealed)
        assert not conn.scalar(text("SELECT has_column_privilege('nexus_app', 'medication_orders', 'name', 'UPDATE')"))
        audited = conn.execute(
            text("SELECT changes FROM audit_events WHERE target_type = 'medicationOrder' AND target_id = :id"),
            {"id": row["id"]},
        ).all()
        assert len(audited) == 2
        for field in ("name", "dose", "instructions", "storedAt"):
            assert body[field] not in str(audited)
            assert body[field] not in caplog.text
    for permission in ("m61.health.read", "m61.medication.administer"):
        with health_db["engine"].begin() as conn:
            grant_role_permission(conn, TENANT_A, "role-nb-teacher", permission)
        try:
            sign_in(client, kc, **TEACHER)
            _post(client, "medication-orders", body, 403)
            _post(client, end, {"endsOn": today.isoformat()}, 403)
        finally:
            with health_db["engine"].begin() as conn:
                revoke_role_permission(conn, TENANT_A, "role-nb-teacher", permission)
