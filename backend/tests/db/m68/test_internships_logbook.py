"""M68 learner logbook scope and human summary decisions."""

from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.m52 import key, manager, post
from tests.db.m60 import API
from tests.db.m64 import activities_db as activities_db
from tests.db.m67 import sign_in_learner
from tests.db.m68 import internship_input
from tests.db.m68 import internships_db as internships_db
from tests.fake_keycloak import FakeKeycloak


def test_summary_decisions(client: TestClient, kc: FakeKeycloak, internships_db: Engine) -> None:
    manager(client, kc)
    row = post(client, "internships", internship_input(internships_db), 201)
    with internships_db.begin() as conn:
        for decision in ("accepted", "edited", "rejected"):
            conn.execute(
                text("""
                INSERT INTO logbook_summaries
                    (id, tenant_id, internship_id, from_week, to_week, summary, reasons, decision, created_at)
                VALUES (:id, 'ten-nb', :internship, '2026-01-05', '2026-01-12', 'Example',
                    ARRAY['Evidence'], 'pending', now())
            """),
                {"id": decision, "internship": row["id"]},
            )
    for decision in ("accepted", "edited", "rejected"):
        path = f"logbook-summaries/{decision}/decide"
        data = {"decision": decision}
        if decision == "edited":
            post(client, path, data, 422)
            data["summary"] = "Edited"
        result = post(client, path, data, 200)
        assert result["decision"] == decision
        assert result["aiGenerated"] is True
        assert result["decidedByStaffProfileId"] is not None
        post(client, path, data, 409)


def test_logbook_scope(client: TestClient, kc: FakeKeycloak, internships_db: Engine) -> None:
    learner_id = sign_in_learner(client, kc, internships_db)
    manager(client, kc)
    row = post(client, "internships", {**internship_input(internships_db), "learnerId": learner_id}, 201)
    assert client.patch(API + f"internships/{row['id']}", json={"status": "active"}, headers=key()).status_code == 200
    other = post(client, "internships", {**internship_input(internships_db), "learnerId": learner_id}, 201)
    body = {
        "internshipId": row["id"],
        "weekStarting": "2026-01-05",
        "tasks": "Tasks",
        "learning": "Learning",
        "hours": 1.25,
        "clientId": str(uuid4()),
        "deviceId": "device",
        "submit": False,
    }
    response = client.post(API + "logbook-entries", json=body)
    assert response.status_code in (403, 404)
    sign_in_learner(client, kc, internships_db)
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(client.post, API + "logbook-entries", json=body)
        second = pool.submit(client.post, API + "logbook-entries", json=body)
        responses = [first.result(), second.result()]
    assert sorted(response.status_code for response in responses) == [200, 201]
    row_id = responses[0].json()["id"]
    assert responses[1].json()["id"] == row_id
    assert client.get(API + "logbook-entries?status=draft").json()["total"] == 1
    assert client.post(API + "logbook-entries", json={**body, "internshipId": other["id"]}).status_code == 409
    response = client.post(
        API + "logbook-entries", json={**body, "internshipId": other["id"], "clientId": str(uuid4())}
    )
    assert response.status_code == 409
    assert client.get(API + "logbook-summaries").json()["total"] == 0
    assert client.post(API + "logbook-entries", json=body).status_code == 200
    for week in ("2026-01-06", "2027-01-04"):
        invalid = {**body, "clientId": str(uuid4()), "weekStarting": week}
        assert client.post(API + "logbook-entries", json=invalid).status_code == 422
    assert client.post(API + "logbook-entries", json={**body, "clientId": str(uuid4())}).status_code == 409
    body["submit"] = True
    assert client.post(API + "logbook-entries", json=body).status_code == 200
    assert client.post(API + "logbook-entries", json=body).status_code == 200
    assert client.post(API + "logbook-entries", json={**body, "tasks": "Changed"}).status_code == 409
    manager(client, kc)
    assert client.get(API + "logbook-entries?status=submitted").json()["total"] == 1
    post(client, f"logbook-entries/{row_id}/return", {"supervisorComment": "Revise"}, 200)
    post(client, f"logbook-entries/{row_id}/return", {"supervisorComment": "Revise"}, 409)
    sign_in_learner(client, kc, internships_db)
    assert client.post(API + "logbook-entries", json=body).status_code == 200
    manager(client, kc)
    post(client, f"logbook-entries/{row_id}/approve", {}, 200)
    post(client, f"logbook-entries/{row_id}/approve", {}, 409)
