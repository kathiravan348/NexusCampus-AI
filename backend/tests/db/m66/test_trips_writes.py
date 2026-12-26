"""M66 trip lifecycle and risk approval."""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.m52 import key, manager, post
from tests.db.m60 import API, TENANT_A, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import record_consent, trip_input, version_input
from tests.db.m66 import trips_db as trips_db
from tests.fake_keycloak import FakeKeycloak


def iso(at: datetime) -> str:
    return at.isoformat().replace("+00:00", "Z")


def plan_departure(client: TestClient, trip_id: str, version: int, kind: str = "departure") -> dict[str, Any]:
    checkpoint = {"kind": kind, "name": "Leaving campus", "place": "Main gate"}
    return post(
        client,
        f"trips/{trip_id}/journey/plan",
        {"tripVersion": version, "checkpoints": [checkpoint], "helpers": []},
        200,
    )


def clear_departure(client: TestClient, view: dict[str, Any]) -> None:
    at = datetime.now(UTC) - timedelta(seconds=5)
    base = {
        "tripId": view["tripId"],
        "tripVersion": view["tripVersion"],
        "checkpointId": view["checkpoints"][0]["id"],
        "deviceId": "dev-gate",
    }
    for person in view["participants"]:
        mark = {"personKind": person["kind"], "personRefId": person["refId"], "status": "present"}
        body = {**base, **mark, "recordedAt": iso(at), "clientId": str(uuid4())}
        post(client, "trip-journey-marks", body, 201)
    cleared: dict[str, object] = {"clearedAt": iso(at + timedelta(seconds=1)), "exceptedPeople": [], "reason": None}
    post(client, "trip-journey-clearances", {**base, **cleared, "clientId": str(uuid4())}, 201)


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
    record_consent(trips_db, trip["id"])
    post(client, path + "/status", {"action": "confirm"}, 200)
    clear_departure(client, plan_departure(client, trip["id"], 1))
    assert client.patch(API + path, json=body["trip"], headers=key()).status_code == 409
    post(client, path + "/versions", version_input(), 422)
    version = post(client, path + "/versions", {**version_input(), "changeSummary": "New plan"}, 201)
    assert version["version"] == 2
    assert client.get(API + "trips?status=open_for_consent").json()["total"] == 1
    refused = post(client, path + "/status", {"action": "confirm"}, 409)
    assert [d["path"] for d in refused["error"]["details"]] == ["risk_approval", "consent"]
    hazards = [{"hazard": "Traffic", "likelihood": 2, "severity": 3, "controls": "Cross together"}]
    second = post(client, "risk-assessments", {"tripId": trip["id"], "hazards": hazards}, 201)
    post(client, f"risk-assessments/{second['id']}/approve", {}, 200)
    record_consent(trips_db, trip["id"])
    post(client, path + "/status", {"action": "confirm"}, 200)
    # The count of version 1 does not carry over, and a plan without a departure count is no count.
    post(client, path + "/status", {"action": "start"}, 409)
    plan_departure(client, trip["id"], 2, kind="stop")
    post(client, path + "/status", {"action": "start"}, 409)
    view = plan_departure(client, trip["id"], 2)
    post(client, path + "/status", {"action": "start"}, 409)
    clear_departure(client, view)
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
