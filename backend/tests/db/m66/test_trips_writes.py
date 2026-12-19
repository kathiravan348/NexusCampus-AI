"""M66 trip lifecycle and risk approval."""

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.m52 import key, manager, post
from tests.db.m60 import API, TENANT_A, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import trip_input, version_input
from tests.db.m66 import trips_db as trips_db
from tests.fake_keycloak import FakeKeycloak


def test_lifecycle(client: TestClient, kc: FakeKeycloak, trips_db: Engine) -> None:
    manager(client, kc)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
    body = {"trip": trip_input(ids), "version": version_input()}
    assert client.post(API + "trips", json=body).status_code == 422
    headers = key()
    created = client.post(API + "trips", json=body, headers=headers)
    assert created.status_code == 201, created.text
    trip = created.json()
    assert client.post(API + "trips", json=body, headers=headers).json() == trip
    path = f"trips/{trip['id']}"
    invalid_leader = {**trip_input(ids), "leaderStaffProfileId": ids["learner_rp"]}
    assert client.patch(API + path, json=invalid_leader, headers=key()).status_code == 404
    staff = next((staff for staff in (ids["staff1"], ids["staff2"]) if staff != ids["staff1"]), None)
    if staff is not None:
        patched = client.patch(API + path, json={**trip_input(ids), "staffStaffProfileIds": [staff]}, headers=key())
        assert patched.status_code == 200, patched.text
        assert patched.json()["staffStaffProfileIds"] == [staff]
    patched = client.patch(API + path, json=trip_input(ids), headers=key())
    assert patched.status_code == 200
    assert patched.json()["staffStaffProfileIds"] == []
    post(client, path + "/status", {"action": "open_consent"}, 409)
    risk = post(
        client,
        "risk-assessments",
        {
            "tripId": trip["id"],
            "hazards": [{"hazard": "Traffic", "likelihood": 2, "severity": 3, "controls": "Cross together"}],
        },
        201,
    )
    post(client, f"risk-assessments/{risk['id']}/approve", {}, 200)
    post(client, f"risk-assessments/{risk['id']}/approve", {}, 409)
    post(client, path + "/status", {"action": "open_consent"}, 200)
    post(client, path + "/status", {"action": "confirm"}, 200)
    assert client.patch(API + path, json=body["trip"], headers=key()).status_code == 409
    post(client, path + "/versions", version_input(), 422)
    version = post(client, path + "/versions", {**version_input(), "changeSummary": "New plan"}, 201)
    assert version["version"] == 2
    assert client.get(API + "trips?status=open_for_consent").json()["total"] == 1
    post(client, path + "/status", {"action": "confirm"}, 200)
    post(client, path + "/status", {"action": "start"}, 200)
    post(client, path + "/versions", {**version_input(), "changeSummary": "Too late"}, 409)
    post(client, path + "/status", {"action": "complete"}, 200)
    post(client, path + "/status", {"action": "cancel"}, 409)


def test_ai_decision(client: TestClient, kc: FakeKeycloak, trips_db: Engine) -> None:
    manager(client, kc)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
    trip = post(client, "trips", {"trip": trip_input(ids), "version": version_input()}, 201)
    with trips_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO trip_ai_drafts
                    (id, tenant_id, trip_version_id, hazards, reasons, decision, created_at)
                SELECT 'm66-test-draft', tenant_id, id,
                    jsonb_build_array(jsonb_build_object('hazard', 'Traffic', 'likelihood', 2,
                        'severity', 3, 'controls', 'Cross together')),
                    ARRAY['Traffic'], 'pending', now()
                FROM trip_versions WHERE trip_id = :trip
            """),
            {"trip": trip["id"]},
        )
    result = client.get(API + f"trip-ai-drafts?tripId={trip['id']}&decision=pending")
    assert result.status_code == 200
    assert result.json()["items"][0]["aiGenerated"] is True
    path = "trip-ai-drafts/m66-test-draft/decide"
    post(client, path, {"decision": "accepted"}, 200)
    post(client, path, {"decision": "accepted"}, 409)
    risks = client.get(API + f"risk-assessments?tripId={trip['id']}").json()["items"]
    assert len(risks) == 1
    assert risks[0]["aiDraftId"] == "m66-test-draft"
    assert risks[0]["approvedAt"] is None
