"""M61 signed health file lifecycle."""

from hashlib import sha256
from typing import Any, cast
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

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
