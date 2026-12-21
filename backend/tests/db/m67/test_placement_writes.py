"""M67 staff writes."""

from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import IntegrityError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import key_name
from tests.db.m52 import key, manager, post
from tests.db.m60 import API, TENANT_A, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m67 import drive_input, recruiter_input, seed_application
from tests.db.m67 import placement_db as placement_db
from tests.fake_keycloak import FakeKeycloak


def test_recruiter_and_drive(client: TestClient, kc: FakeKeycloak, placement_db: Engine) -> None:
    manager(client, kc)
    assert client.post(API + "recruiters", json=recruiter_input()).status_code == 422
    headers = key()
    response = client.post(API + "recruiters", json=recruiter_input(), headers=headers)
    assert response.status_code == 201, response.text
    assert client.post(API + "recruiters", json=recruiter_input(), headers=headers).json() == response.json()
    recruiter = response.json()["id"]
    drive = post(client, "placement-drives", drive_input(recruiter), 201)
    path = API + f"placement-drives/{drive['id']}"
    assert client.patch(path, json={"status": "completed"}, headers=key()).status_code == 409
    assert client.patch(path, json={"ctcMin": 100}, headers=key()).status_code == 422
    for status in ("open", "closed", "completed"):
        response = client.patch(path, json={"status": status}, headers=key())
        assert response.status_code == 200, response.text
    assert client.patch(path, json={"title": "Other"}, headers=key()).status_code == 409
    assert client.patch(API + f"recruiters/{recruiter}", json={"status": "blocked"}, headers=key()).status_code == 200
    post(client, "placement-drives", drive_input(recruiter), 409)


def test_guidance_sealed(client: TestClient, kc: FakeKeycloak, placement_db: Engine) -> None:
    manager(client, kc)
    with placement_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
    body = {
        "learnerId": ids["learner"],
        "at": "2026-12-19T00:00:00Z",
        "topic": "Career planning",
        "notes": "Discuss interests",
        "nextStep": "Prepare examples",
    }
    headers = key()
    response = client.post(API + "guidance-sessions", json=body, headers=headers)
    assert response.status_code == 201, response.text
    row = response.json()
    assert row["notes"] == "Discuss interests"
    assert row["topic"] == "Career planning"
    with placement_db.begin() as conn:
        sealed = conn.scalar(text("SELECT topic FROM guidance_sessions WHERE id = :id"), {"id": row["id"]})
        assert sealed and sealed.startswith("v1:") and sealed != row["topic"]
    with pytest.raises(IntegrityError), placement_db.begin() as conn:
        conn.execute(text("UPDATE guidance_sessions SET topic = 'plaintext' WHERE id = :id"), {"id": row["id"]})
    cipher: FieldCipher = cast(FastAPI, client.app).state.field_cipher
    assert client.portal is not None
    wrong = client.portal.call(
        cipher.encrypt, key_name(TENANT_A, "tenant_data"), "guidance_sessions.topic", row["topic"]
    )
    with placement_db.begin() as conn:
        conn.execute(
            text("UPDATE guidance_sessions SET topic = :wrong WHERE id = :id"), {"id": row["id"], "wrong": wrong}
        )
    assert client.get(API + "guidance-sessions").json()["items"][0]["topic"] is None
    replay = client.post(API + "guidance-sessions", json=body, headers=headers)
    assert replay.status_code == 201 and replay.json()["topic"] is None
    with placement_db.begin() as conn:
        assert (
            conn.scalar(text("SELECT count(*) FROM idempotency_keys WHERE response IS NULL AND status_code = 201")) >= 1
        )
    with placement_db.begin() as conn:
        assert (
            conn.scalar(text("SELECT notes FROM guidance_sessions WHERE id = :id"), {"id": row["id"]}) != row["notes"]
        )
    response = client.patch(API + f"guidance-sessions/{row['id']}", json={"notes": None}, headers=key())
    assert response.status_code == 200, response.text
    assert response.json()["notes"] is None
    with pytest.raises(IntegrityError), placement_db.begin() as conn:
        conn.execute(text("UPDATE guidance_sessions SET notes = 'plain' WHERE id = :id"), {"id": row["id"]})
    with placement_db.begin() as conn:
        before = conn.scalar(
            text("""
                SELECT count(*) FROM audit_events WHERE tenant_id = 'ten-nb'
                    AND action = 'm67.placement.read' AND target_type = 'guidanceSession' AND target_id IS NULL
            """)
        )
    assert client.get(API + "guidance-sessions").json()["items"][0]["nextStep"] == "Prepare examples"
    with placement_db.begin() as conn:
        assert (
            conn.scalar(
                text("""
                SELECT count(*) FROM audit_events WHERE tenant_id = 'ten-nb'
                    AND action = 'm67.placement.read' AND target_type = 'guidanceSession' AND target_id IS NULL
            """)
            )
            == before + 1
        )


def test_results_offers_and_match(client: TestClient, kc: FakeKeycloak, placement_db: Engine) -> None:
    manager(client, kc)
    recruiter = post(client, "recruiters", recruiter_input(), 201)
    drive = post(client, "placement-drives", {**drive_input(recruiter["id"]), "rounds": ["First", "Second"]}, 201)
    with placement_db.begin() as conn:
        ids = seed_application(conn, drive["id"], "applied")
        conn.execute(
            text("""
            INSERT INTO job_matches (id, tenant_id, drive_id, learner_id, band, reasons, decision, created_at)
            VALUES ('m67-match', :tenant, :drive, :learner, 'strong', 'v1:unreadable', 'pending', now())
        """),
            {"tenant": TENANT_A, "drive": drive["id"], **ids},
        )
    with pytest.raises(IntegrityError), placement_db.begin() as conn:
        conn.execute(text("UPDATE placement_applications SET status = 'not_selected' WHERE id = 'm67-application'"))
    with pytest.raises(IntegrityError), placement_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO placement_applications (id, tenant_id, drive_id, learner_id, resume_file_id,
                    current_round, status, created_at, updated_at)
                SELECT 'm67-duplicate', tenant_id, drive_id, learner_id, resume_file_id,
                    current_round, status, created_at, updated_at FROM placement_applications
                WHERE id = 'm67-application'
            """)
        )
    path = "placement-applications/m67-application/result"
    offer = {
        "applicationId": "m67-application",
        "role": "Analyst",
        "ctcAnnual": 10000,
        "currency": "INR",
        "joiningOn": None,
        "offerLetterFileId": None,
    }
    post(client, "placement-offers", offer, 409)
    post(client, path, {"outcome": "advance"}, 409)
    post(client, path, {"outcome": "shortlist"}, 200)
    post(client, path, {"outcome": "advance"}, 200)
    post(client, path, {"outcome": "advance"}, 200)
    response = client.patch(API + f"placement-drives/{drive['id']}", json={"rounds": ["First"]}, headers=key())
    assert response.status_code == 409
    post(client, path, {"outcome": "advance"}, 409)
    selected = post(client, path, {"outcome": "selected"}, 200)
    assert selected["decidedByStaffProfileId"] is not None
    created = post(client, "placement-offers", offer, 201)
    with pytest.raises(IntegrityError), placement_db.begin() as conn:
        conn.execute(text("UPDATE placement_offers SET status = 'accepted' WHERE id = :id"), {"id": created["id"]})
    post(client, "placement-offers", offer, 409)
    post(client, f"placement-offers/{created['id']}/revoke", {}, 200)
    post(client, f"placement-offers/{created['id']}/revoke", {}, 409)
    match = post(client, "job-matches/m67-match/decide", {"decision": "shown"}, 200)
    assert match["decidedByStaffProfileId"] is not None
    post(client, "job-matches/m67-match/decide", {"decision": "dismissed"}, 409)
