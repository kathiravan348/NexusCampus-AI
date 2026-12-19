"""M67 file actor checks."""

from hashlib import sha256
from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.core.storage import FakeStore
from nexus.modules.m67 import files
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import key, manager, post
from tests.db.m60 import API, TEACHER, TENANT_A, grant_role_permission, revoke_role_permission
from tests.db.m64 import activities_db as activities_db
from tests.db.m67 import drive_input, recruiter_input, seed_application
from tests.db.m67 import placement_db as placement_db
from tests.fake_keycloak import FakeKeycloak


def test_file_actor_and_application(client: TestClient, kc: FakeKeycloak, placement_db: Engine) -> None:
    manager(client, kc)
    content = b"resume"
    body = {
        "kind": "resume",
        "applicationId": None,
        "contentType": "application/pdf",
        "sizeBytes": len(content),
        "sha256": sha256(content).hexdigest(),
    }
    post(client, "placement-files/uploads", body, 403)
    post(client, "placement-files/uploads", {**body, "kind": "offer_letter", "applicationId": "unknown"}, 422)
    post(client, "placement-files/unknown/complete", {}, 404)
    assert client.get(API + "placement-files/unknown/file").status_code == 404


def test_offer_letter(
    client: TestClient, kc: FakeKeycloak, placement_db: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    manager(client, kc)
    store = FakeStore(cast(FastAPI, client.app).state.settings)
    monkeypatch.setattr(files, "object_store", lambda settings: store)
    recruiter = post(client, "recruiters", recruiter_input(), 201)
    drive = post(client, "placement-drives", drive_input(recruiter["id"]), 201)
    with placement_db.begin() as conn:
        seed_application(conn, drive["id"], "applied")
    content = b"offer letter"
    body = {
        "kind": "offer_letter",
        "applicationId": "m67-application",
        "contentType": "application/pdf",
        "sizeBytes": len(content),
        "sha256": sha256(content).hexdigest(),
    }
    post(client, "placement-files/uploads", body, 422)
    with placement_db.begin() as conn:
        conn.execute(text("UPDATE placement_applications SET status = 'selected' WHERE id = 'm67-application'"))
    headers = key()
    response = client.post(API + "placement-files/uploads", json=body, headers=headers)
    assert response.status_code == 201, response.text
    upload = response.json()
    assert client.post(API + "placement-files/uploads", json=body, headers=headers).json() == upload
    assert (
        client.post(API + "placement-files/uploads", json={**body, "sizeBytes": 1}, headers=headers).status_code == 409
    )
    path = f"placement-files/{upload['fileId']}"
    post(client, path + "/complete", {}, 409)
    with placement_db.begin() as conn:
        held = conn.scalar(
            text("""
                SELECT 1 FROM role_permissions WHERE tenant_id = 'ten-nb' AND role_id = 'role-nb-teacher'
                    AND permission_code = 'm67.placement.manage'
            """)
        )
        grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m67.placement.manage")
    try:
        sign_in(client, kc, **TEACHER)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        post(client, path + "/complete", {}, 404)
    finally:
        with placement_db.begin() as conn:
            if held is None:
                revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m67.placement.manage")
    manager(client, kc)
    store.put(TENANT_A, upload["upload"]["fields"]["key"], "application/pdf", b"wrong")
    post(client, path + "/complete", {}, 422)
    store.put(TENANT_A, upload["upload"]["fields"]["key"], "application/pdf", b"x" * len(content))
    post(client, path + "/complete", {}, 422)
    store.put(TENANT_A, upload["upload"]["fields"]["key"], "application/pdf", content)
    completed = post(client, path + "/complete", {}, 200)
    assert completed["kind"] == "offer_letter"
    response = client.get(API + path + "/file")
    assert response.status_code == 200, response.text
    assert response.headers["Cache-Control"] == "no-store"
    offer = {
        "applicationId": "m67-application",
        "role": "Analyst",
        "ctcAnnual": 10000,
        "currency": "INR",
        "joiningOn": None,
        "offerLetterFileId": upload["fileId"],
    }
    post(client, "placement-offers", offer, 201)
    post(client, "placement-offers", offer, 422)
