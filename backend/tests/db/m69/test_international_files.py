"""M69 private file round trip."""

from hashlib import sha256
from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import IntegrityError

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.core.storage import FakeStore
from nexus.modules.m69 import files
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import key, manager, post
from tests.db.m60 import API, TEACHER, TENANT_A, TENANT_B, grant_role_permission, revoke_role_permission, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m69 import international_db as international_db
from tests.db.m69 import profile_input
from tests.fake_keycloak import FakeKeycloak


def test_evidence(
    client: TestClient, kc: FakeKeycloak, international_db: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    manager(client, kc)
    with international_db.begin() as conn:
        learner = tenant_ids(conn, TENANT_A)["learner"]
    store = FakeStore(cast(FastAPI, client.app).state.settings)
    monkeypatch.setattr(files, "object_store", lambda settings: store)
    content = b"evidence"
    body = {
        "purpose": "transfer_evidence",
        "learnerId": learner,
        "contentType": "application/pdf",
        "sizeBytes": len(content),
        "sha256": sha256(content).hexdigest(),
    }
    headers = key()
    response = client.post(API + "international-files/uploads", json=body, headers=headers)
    assert response.status_code == 201, response.text
    upload = response.json()
    assert client.post(API + "international-files/uploads", json=body, headers=headers).json() == upload
    assert (
        client.post(API + "international-files/uploads", json={**body, "sizeBytes": 1}, headers=headers).status_code
        == 409
    )
    path = f"international-files/{upload['fileId']}"
    post(client, path + "/complete", {}, 409)
    store.put(TENANT_A, upload["upload"]["fields"]["key"], "application/pdf", b"wrong")
    post(client, path + "/complete", {}, 422)
    store.put(TENANT_A, upload["upload"]["fields"]["key"], "application/pdf", content)
    post(client, path + "/complete", {}, 200)
    assert post(client, path + "/complete", {}, 200)["id"] == upload["fileId"]
    for change in (
        "purpose = 'unknown'",
        "content_type = 'text/plain'",
        "size_bytes = 0",
        "sha256 = 'invalid'",
    ):
        with pytest.raises(IntegrityError), international_db.begin() as conn:
            conn.execute(text(f"UPDATE international_files SET {change}"))  # noqa: S608
    response = client.get(API + path + "/file")
    assert response.status_code == 200, response.text
    assert response.headers["Cache-Control"] == "no-store"
    assert client.get(API + "international-files/unknown/file").status_code == 404
    with international_db.begin() as conn:
        other_learner = tenant_ids(conn, TENANT_B)["learner"]
        conn.execute(
            text("""
                INSERT INTO international_files
                SELECT 'm69-other-file', CAST(:tenant AS varchar), purpose, :learner, content_type, size_bytes,
                    sha256, object_key, (SELECT id FROM role_profiles WHERE tenant_id = CAST(:tenant AS varchar)
                        AND kind = 'staff' LIMIT 1), uploaded_by_user_id, expires_at, completed_at, created_at
                FROM international_files WHERE id = :id
            """),
            {"tenant": TENANT_B, "learner": other_learner, "id": upload["fileId"]},
        )
    assert client.get(API + "international-files/m69-other-file/file").status_code == 404
    post(client, "international-files/m69-other-file/complete", {}, 404)
    transfer = {
        "learnerId": learner,
        "exchangeEnrolmentId": None,
        "externalInstitution": "Example College",
        "externalCourse": "Maths",
        "externalCredits": 2.5,
        "mappedCourseId": None,
        "evidenceFileIds": [upload["fileId"]],
    }
    post(client, "credit-transfers", {**transfer, "exchangeEnrolmentId": "unknown"}, 404)
    post(client, "credit-transfers", {**transfer, "evidenceFileIds": ["m69-other-file"]}, 422)
    headers = key()
    response = client.post(API + "credit-transfers", json=transfer, headers=headers)
    assert response.status_code == 201, response.text
    row = response.json()
    assert client.post(API + "credit-transfers", json=transfer, headers=headers).json() == row
    assert (
        client.post(API + "credit-transfers", json={**transfer, "externalCredits": 3}, headers=headers).status_code
        == 409
    )
    post(client, "credit-transfers", transfer, 422)
    for change in (
        "external_credits = 0.25",
        "status = 'approved'",
        "status = 'rejected'",
        "reason = 'plain'",
    ):
        with pytest.raises(IntegrityError), international_db.begin() as conn:
            conn.execute(text(f"UPDATE credit_transfers SET {change} WHERE id = :id"), {"id": row["id"]})  # noqa: S608
    decision = {"decision": "rejected", "mappedCourseId": None, "reason": "Review required"}
    result = post(client, f"credit-transfers/{row['id']}/decide", decision, 200)
    assert result["reason"] == decision["reason"]
    assert result["externalCredits"] == 2.5
    with international_db.begin() as conn:
        sealed = conn.scalar(text("SELECT reason FROM credit_transfers WHERE id = :id"), {"id": row["id"]})
        assert sealed != decision["reason"]
    assert client.get(API + "credit-transfers?status=rejected").json()["items"][0]["reason"] == decision["reason"]
    post(client, f"credit-transfers/{row['id']}/decide", decision, 409)


def test_file_permissions(
    client: TestClient, kc: FakeKeycloak, international_db: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    manager(client, kc)
    with international_db.begin() as conn:
        learner = tenant_ids(conn, TENANT_A)["learner"]
        held = list(
            conn.execute(
                text("""
                    DELETE FROM role_permissions WHERE tenant_id = 'ten-nb' AND role_id = 'role-nb-teacher'
                        AND permission_code LIKE 'm69.%'
                    RETURNING permission_code
                """)
            ).scalars()
        )
        grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m69.international.read")
    try:
        store = FakeStore(cast(FastAPI, client.app).state.settings)
        monkeypatch.setattr(files, "object_store", lambda settings: store)
        content = b"passport"
        body = {
            "purpose": "passport",
            "learnerId": learner,
            "contentType": "application/pdf",
            "sizeBytes": len(content),
            "sha256": sha256(content).hexdigest(),
        }
        upload = post(client, "international-files/uploads", body, 201)
        path = f"international-files/{upload['fileId']}"
        form = upload["upload"]
        assert isinstance(form, dict)
        store.put(TENANT_A, form["fields"]["key"], "application/pdf", content)
        post(client, path + "/complete", {}, 200)
        sign_in(client, kc, **TEACHER)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        assert client.get(API + path + "/file").status_code == 403
        manager(client, kc)
        profile = post(client, "international-profiles", profile_input(learner), 201)
        profile_path = API + f"international-profiles/{profile['id']}"
        response = client.patch(profile_path, json={"passportFileIds": [upload["fileId"]]}, headers=key())
        assert response.status_code == 200, response.text
        response = client.patch(
            profile_path, json={"passportFileIds": [upload["fileId"], upload["fileId"]]}, headers=key()
        )
        assert response.status_code == 422
        sign_in(client, kc, **TEACHER)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        assert client.get(API + path + "/file").status_code == 200
        with international_db.begin() as conn:
            grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m69.international.manage")
        sign_in(client, kc, **TEACHER)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        post(client, "credit-transfers/unknown/decide", {"decision": "approved"}, 403)
    finally:
        with international_db.begin() as conn:
            for permission in ("m69.international.read", "m69.international.manage"):
                revoke_role_permission(conn, TENANT_A, "role-nb-teacher", permission)
            for permission in held:
                grant_role_permission(conn, TENANT_A, "role-nb-teacher", permission)
