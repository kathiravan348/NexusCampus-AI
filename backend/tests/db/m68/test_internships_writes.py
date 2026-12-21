"""M68 staff transitions and replay."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError

from tests.db.m52 import key, manager, post
from tests.db.m60 import API
from tests.db.m64 import activities_db as activities_db
from tests.db.m68 import internship_input
from tests.db.m68 import internships_db as internships_db
from tests.fake_keycloak import FakeKeycloak


def test_staff_writes(client: TestClient, kc: FakeKeycloak, internships_db: Engine) -> None:
    manager(client, kc)
    body = internship_input(internships_db)
    assert client.post(API + "internships", json=body).status_code == 422
    replay_key = key()
    first = client.post(API + "internships", json=body, headers=replay_key)
    assert first.status_code == 201, first.text
    replay = client.post(API + "internships", json=body, headers=replay_key)
    assert replay.status_code == 200
    assert replay.json() == first.json()
    row = first.json()
    path = API + f"internships/{row['id']}"
    assert client.patch(path, json={}, headers=key()).status_code == 422
    review = {
        "stage": "mid",
        "ratings": [{"criterion": "Skills", "score": 4}],
        "comments": "Excellent work",
        "recommendHire": None,
    }
    post(client, f"internships/{row['id']}/employer-reviews", review, 409)
    assert client.patch(path, json={"status": "completed"}, headers=key()).status_code == 409
    assert client.patch(path, json={"status": "active"}, headers=key()).status_code == 200
    headers = key()
    endpoint = API + f"internships/{row['id']}/employer-reviews"
    created = client.post(endpoint, json=review, headers=headers)
    assert created.status_code == 201
    saved = created.json()
    replay = client.post(endpoint, json=review, headers=headers)
    assert replay.status_code == 200 and replay.json() == saved
    assert saved["submittedVia"] == "mentor_entry"
    assert saved["comments"] == "Excellent work"
    with internships_db.begin() as conn:
        sealed = conn.scalar(text("SELECT comments FROM employer_reviews WHERE id = :id"), {"id": saved["id"]})
        assert sealed and sealed.startswith("v1:")
    for statement in (
        "UPDATE employer_reviews SET stage = stage",
        "DELETE FROM employer_reviews",
        "TRUNCATE employer_reviews",
    ):
        with pytest.raises(DBAPIError), internships_db.begin() as conn:
            conn.execute(text(statement))
    post(client, f"internships/{row['id']}/employer-reviews", review, 409)
    assert client.patch(path, json={"status": "completed"}, headers=key()).status_code == 200
    assert client.patch(path, json={"role": "Other"}, headers=key()).status_code == 409
    other = post(client, "internships", body, 201)
    path = API + f"internships/{other['id']}"
    assert client.patch(path, json={"status": "terminated"}, headers=key()).status_code == 422
    reply = client.patch(path, json={"status": "terminated", "terminatedReason": "Ended"}, headers=key())
    assert reply.status_code == 200
    assert reply.json()["terminatedReason"] == "Ended"
    with internships_db.begin() as conn:
        sealed = conn.scalar(text("SELECT terminated_reason FROM internships WHERE id = :id"), {"id": other["id"]})
        assert sealed and sealed.startswith("v1:")
    with pytest.raises(DBAPIError), internships_db.begin() as conn:
        conn.execute(text("UPDATE internships SET terminated_reason = 'plaintext' WHERE id = :id"), {"id": other["id"]})
    with internships_db.begin() as conn:
        nonstaff = conn.scalar(text("SELECT role_profile_id FROM learners WHERE id = :id"), {"id": body["learnerId"]})
    post(client, "internships", {**body, "mentorStaffProfileId": nonstaff}, 409)
