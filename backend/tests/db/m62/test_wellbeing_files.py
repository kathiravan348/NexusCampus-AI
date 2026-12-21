"""M62 PIA upload lifecycle and risk-switch protection."""

from hashlib import sha256
from typing import Any, cast
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.core.storage import FakeStore
from nexus.modules.m62 import files
from tests.db.auth_fixtures import sign_in
from tests.db.m60 import API, MANAGER, TEACHER, TENANT_A, TENANT_B, grant_role_permission, revoke_role_permission
from tests.db.m60.test_visitor_writes import _post
from tests.db.m62.test_wellbeing import wellbeing_db as wellbeing_db
from tests.fake_keycloak import FakeKeycloak


def test_pia_upload(
    client: TestClient,
    kc: FakeKeycloak,
    wellbeing_db: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    store = FakeStore(cast(FastAPI, client.app).state.settings)
    monkeypatch.setattr(files, "object_store", lambda settings: store)
    sign_in(client, kc, **MANAGER)
    content = b"Private fictional assessment"
    data = {
        "purpose": "pia",
        "contentType": "application/pdf",
        "sizeBytes": len(content),
        "sha256": sha256(content).hexdigest(),
    }

    def switch(file_id: str, status: int, enabled: bool = True) -> None:
        response = client.put(
            API + "risk-signal-setting",
            json={"enabled": enabled, "piaFileId": file_id},
            headers={CSRF_HEADER: client.cookies[CSRF_COOKIE], "Idempotency-Key": str(uuid4())},
        )
        assert response.status_code == status, response.text
        if status == 422:
            assert response.json()["error"]["details"][0]["path"] == "piaFileId"

    _post(client, "wellbeing-files/uploads", data, 422, key=None, field="Idempotency-Key")
    upload = _post(client, "wellbeing-files/uploads", data, 201).json()
    file_id = upload["fileId"]
    path = f"wellbeing-files/{file_id}"
    switch("missing", 422)
    switch(file_id, 422)
    assert client.get(API + path + "/file").status_code == 404
    _post(client, path + "/complete", {}, 409)
    key = upload["upload"]["fields"]["key"]
    store.put(TENANT_A, key, "application/pdf", b"bad")
    bad = _post(client, path + "/complete", {}, 422)
    assert {detail["path"] for detail in bad.json()["error"]["details"]} == {"sizeBytes", "sha256"}
    store.put(TENANT_A, key, "application/pdf", b"x" * len(content))
    _post(client, path + "/complete", {}, 422, field="sha256")
    store.put(TENANT_A, key, "application/pdf", content)
    _post(client, path + "/complete", {}, 200)
    switch(file_id, 200)
    switch(file_id, 200, enabled=False)
    result = client.get(API + path + "/file")
    assert result.status_code == 200
    assert result.headers["Cache-Control"] == "no-store"
    with wellbeing_db["engine"].begin() as conn:
        conn.execute(
            text("""
                INSERT INTO wellbeing_files (id, tenant_id, purpose, content_type, size_bytes,
                    sha256, object_key, uploaded_by_staff_profile_id, completed_at)
                SELECT 'foreign-pia', CAST(:tenant AS varchar), purpose, content_type, size_bytes, sha256, object_key,
                    (SELECT id FROM role_profiles WHERE tenant_id = :tenant AND kind = 'staff' LIMIT 1),
                    completed_at FROM wellbeing_files WHERE id = :id
            """),
            {"tenant": TENANT_B, "id": file_id},
        )
        assert (
            conn.scalar(
                text("""
            SELECT count(*) FROM audit_events
            WHERE target_type = 'wellbeingFile' AND target_id = :id AND action = 'm62.wellbeing.read'
        """),
                {"id": file_id},
            )
            == 1
        )
        assert not conn.scalar(
            text("SELECT has_column_privilege('nexus_app', 'wellbeing_files', 'object_key', 'UPDATE')")
        )
    switch("foreign-pia", 422)
    _post(client, "wellbeing-files/foreign-pia/complete", {}, 404)
    assert client.get(API + "wellbeing-files/foreign-pia/file").status_code == 404
    with pytest.raises(ProgrammingError), wellbeing_db["engine"].begin() as conn:
        conn.execute(text("SET LOCAL ROLE nexus_app"))
        conn.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": TENANT_A})
        conn.execute(text("UPDATE wellbeing_files SET object_key = 'changed'"))
    for permission in ("m62.behaviour.read", "m62.counselling.manage"):
        with wellbeing_db["engine"].begin() as conn:
            grant_role_permission(conn, TENANT_A, "role-nb-teacher", permission)
        try:
            sign_in(client, kc, **TEACHER)
            _post(client, "wellbeing-files/uploads", data, 403)
            _post(client, path + "/complete", {}, 403)
            assert client.get(API + path + "/file").status_code == 403
        finally:
            with wellbeing_db["engine"].begin() as conn:
                revoke_role_permission(conn, TENANT_A, "role-nb-teacher", permission)
    assert content.decode() not in caplog.text
