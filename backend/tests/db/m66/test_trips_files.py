"""M66 consent scan lifecycle."""

from hashlib import sha256
from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.core.storage import FakeStore
from nexus.modules.m66 import files
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import key, manager, post
from tests.db.m60 import API, GUARDIAN, TENANT_A, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import minor_participant as minor_participant
from tests.db.m66 import trip_input, version_input
from tests.db.m66 import trips_db as trips_db
from tests.fake_keycloak import FakeKeycloak


@pytest.mark.usefixtures("minor_participant")
def test_upload(client: TestClient, kc: FakeKeycloak, trips_db: Engine, monkeypatch: pytest.MonkeyPatch) -> None:
    manager(client, kc)
    store = FakeStore(cast(FastAPI, client.app).state.settings)
    monkeypatch.setattr(files, "object_store", lambda settings: store)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
    trip = post(client, "trips", {"trip": trip_input(ids), "version": version_input()}, 201)
    content = b"consent"
    body = {
        "tripId": trip["id"],
        "learnerId": ids["learner"],
        "contentType": "application/pdf",
        "sizeBytes": len(content),
        "sha256": sha256(content).hexdigest(),
    }
    headers = key()
    response = client.post(API + "trip-consent-files/uploads", json=body, headers=headers)
    assert response.status_code == 201, response.text
    upload = response.json()
    assert client.post(API + "trip-consent-files/uploads", json=body, headers=headers).json() == upload
    conflict = client.post(API + "trip-consent-files/uploads", json={**body, "sizeBytes": 1}, headers=headers)
    assert conflict.status_code == 409
    path = f"trip-consent-files/{upload['fileId']}"
    post(client, path + "/complete", {}, 409)
    store.put(TENANT_A, upload["upload"]["fields"]["key"], "application/pdf", b"wrong")
    post(client, path + "/complete", {}, 422)
    store.put(TENANT_A, upload["upload"]["fields"]["key"], "application/pdf", content)
    post(client, path + "/complete", {}, 200)
    result = client.get(API + path + "/file")
    assert result.status_code == 200, result.text
    assert result.headers["Cache-Control"] == "no-store"
    with trips_db.begin() as conn:
        guardian = conn.scalar(text("SELECT person_id FROM users WHERE email = :email"), {"email": GUARDIAN["email"]})
        conn.execute(
            text("""
                INSERT INTO guardian_relationships
                    (id, tenant_id, guardian_person_id, learner_person_id, kind, parental_responsibility,
                     lives_with_learner, contact_priority, pickup_right, effective_from)
                SELECT 'm64-test-relationship', tenant_id, :guardian, person_id, 'parent', true,
                    true, 1, 'not_allowed', '2000-01-01'
                FROM role_profiles WHERE id = :profile
            """),
            {"guardian": guardian, "profile": ids["learner_rp"]},
        )
        conn.execute(text("UPDATE trips SET status = 'open_for_consent' WHERE id = :id"), {"id": trip["id"]})
    consent = {
        "tripId": trip["id"],
        "learnerId": ids["learner"],
        "guardianPersonId": guardian,
        "decision": "given",
        "medicalNoteShared": False,
        "signatureMethod": "paper_scan",
        "paperFileId": upload["fileId"],
    }
    post(client, "trip-consents", consent, 201)
    post(client, "trip-consents", consent, 422)
    for statement in (
        "UPDATE trip_consents SET decision = 'withdrawn'",
        "DELETE FROM trip_consents",
        "TRUNCATE trip_consents",
    ):
        with pytest.raises(DBAPIError, match="append-only"), trips_db.begin() as conn:
            conn.execute(text(statement))
    assert client.get(API + "trip-consent-files/unknown/file").status_code == 404
    post(client, "trip-consent-files/unknown/complete", {}, 404)
    sign_in(client, kc, **GUARDIAN)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    assert client.get(API + path + "/file").status_code == 403
    post(client, "trip-consent-files/uploads", body, 403)
