"""M66 journey attendance checkpoints: planning, append-only marks, clearances and replay."""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import ProgrammingError

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import key, manager, post
from tests.db.m60 import API, TENANT_A, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import record_consent, trip_input, version_input
from tests.db.m66 import trips_db as trips_db
from tests.fake_keycloak import FakeKeycloak


def iso(dt: datetime) -> str:
    return dt.isoformat().replace("+00:00", "Z")


def sample_plan(version: int = 1) -> dict[str, object]:
    return {
        "tripVersion": version,
        "checkpoints": [
            {"kind": "departure", "name": "Leaving campus", "place": "Main gate", "plannedAt": "2026-12-20T07:00:00Z"},
            {"kind": "bus", "name": "Board bus 1", "place": "Campus bay", "plannedAt": "2026-12-20T07:10:00Z"},
            {"kind": "stop", "name": "Rest stop", "place": "Highway plaza", "plannedAt": "2026-12-20T08:30:00Z"},
            {"kind": "activity", "name": "Museum entry", "place": "City Museum", "plannedAt": "2026-12-20T09:30:00Z"},
            {"kind": "return", "name": "Back at school", "place": "Main gate", "plannedAt": "2026-12-20T12:00:00Z"},
        ],
        "helpers": [{"name": "Asha Nair", "roleLabel": "Parent helper"}],
    }


def sign_as(client: TestClient, kc: FakeKeycloak, *, tenant: str, email: str, sub: str) -> None:
    sign_in(client, kc, organization=[tenant], email=email, sub=sub)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]


def jpost(client: TestClient, path: str, body: dict[str, object], status: int) -> dict[str, Any]:
    return post(client, path, body, status)


def setup_confirmed_trip(client: TestClient, ids: dict[str, str], db: Engine) -> dict[str, Any]:
    staff_list = [ids["staff2"]] if ids.get("staff2") and ids["staff2"] != ids["staff1"] else []
    trip = jpost(
        client,
        "trips",
        {"trip": {**trip_input(ids), "staffStaffProfileIds": staff_list}, "version": version_input()},
        201,
    )
    risk = jpost(
        client,
        "risk-assessments",
        {
            "tripId": trip["id"],
            "hazards": [{"hazard": "Road crossing", "likelihood": 2, "severity": 3, "controls": "Buddy pairs"}],
        },
        201,
    )
    jpost(client, f"risk-assessments/{risk['id']}/approve", {}, 200)
    jpost(client, f"trips/{trip['id']}/status", {"action": "open_consent"}, 200)
    record_consent(db, str(trip["id"]))
    jpost(client, f"trips/{trip['id']}/status", {"action": "confirm"}, 200)
    return trip


def test_journey_plan_marks_clearance_and_replay(client: TestClient, kc: FakeKeycloak, trips_db: Engine) -> None:
    manager(client, kc)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        staff_sql = text(
            "SELECT u.id, u.email FROM users u JOIN role_profiles rp ON rp.person_id=u.person_id WHERE rp.id=:rp"
        )
        staff1_user = conn.execute(staff_sql, {"rp": ids["staff1"]}).one()
        staff2_user = conn.execute(staff_sql, {"rp": ids["staff2"]}).one()
    trip_id = str(setup_confirmed_trip(client, ids, trips_db)["id"])

    # Reject coordinates / extra fields on plan (422) and stale version (409).
    bad_cp = {**sample_plan(1)["checkpoints"][0], "lat": 12.9, "lng": 77.5}  # type: ignore[index]
    post(client, f"trips/{trip_id}/journey/plan", {**sample_plan(1), "checkpoints": [bad_cp]}, 422)
    post(client, f"trips/{trip_id}/journey/plan", sample_plan(2), 409)

    plan_hdr = key()
    planned = client.post(API + f"trips/{trip_id}/journey/plan", json=sample_plan(1), headers=plan_hdr)
    assert planned.status_code == 200, planned.text
    view = planned.json()
    assert client.post(API + f"trips/{trip_id}/journey/plan", json=sample_plan(1), headers=plan_hdr).json() == view
    assert [cp["kind"] for cp in view["checkpoints"]] == ["departure", "bus", "stop", "activity", "return"]
    assert len(view["participants"]) == 4
    dep = view["checkpoints"][0]
    assert (dep["expectedCount"], dep["confirmedCount"], dep["missingCount"], dep["cleared"]) == (4, 0, 4, False)

    # Cannot start trip before departure checkpoint is cleared (409).
    post(client, f"trips/{trip_id}/status", {"action": "start"}, 409)

    now = datetime.now(UTC) - timedelta(seconds=5)
    learner_ref = next(p for p in view["participants"] if p["kind"] == "learner")
    helper_ref = next(p for p in view["participants"] if p["kind"] == "helper")
    staff_refs = [p for p in view["participants"] if p["kind"] == "staff"]
    base_mark = {
        "tripId": trip_id,
        "tripVersion": 1,
        "checkpointId": dep["id"],
        "personKind": learner_ref["kind"],
        "personRefId": learner_ref["refId"],
        "status": "present",
        "recordedAt": iso(now),
        "clientId": str(uuid4()),
        "deviceId": "dev-bus-1",
    }
    post(client, "trip-journey-marks", {**base_mark, "latitude": 12.9}, 422)
    post(client, "trip-journey-marks", {**base_mark, "recordedAt": iso(datetime.now(UTC) + timedelta(minutes=5))}, 409)
    post(client, "trip-journey-marks", {**base_mark, "tripVersion": 2}, 409)
    post(client, "trip-journey-marks", {**base_mark, "personRefId": "unknown-learner"}, 409)

    # Append-only mark + idempotent replay + mismatch replay + plan lock.
    first = jpost(client, "trip-journey-marks", base_mark, 201)
    assert (first["checkpoints"][0]["confirmedCount"], first["checkpoints"][0]["missingCount"]) == (1, 3)
    assert jpost(client, "trip-journey-marks", base_mark, 200)["checkpoints"][0]["confirmedCount"] == 1
    post(client, "trip-journey-marks", {**base_mark, "deviceId": "dev-other"}, 409)
    post(client, "trip-journey-marks", {**base_mark, "status": "missing"}, 409)
    post(client, f"trips/{trip_id}/journey/plan", sample_plan(1), 409)

    for idx, p in enumerate([*staff_refs, helper_ref], start=1):
        post(
            client,
            "trip-journey-marks",
            {
                **base_mark,
                "personKind": p["kind"],
                "personRefId": p["refId"],
                "recordedAt": iso(now + timedelta(seconds=idx)),
                "clientId": str(uuid4()),
            },
            201,
        )
    after_missing = jpost(
        client,
        "trip-journey-marks",
        {**base_mark, "status": "missing", "recordedAt": iso(now + timedelta(seconds=4)), "clientId": str(uuid4())},
        201,
    )
    assert (after_missing["checkpoints"][0]["confirmedCount"], after_missing["checkpoints"][0]["missingCount"]) == (
        3,
        1,
    )

    clear_base = {
        "tripId": trip_id,
        "tripVersion": 1,
        "checkpointId": dep["id"],
        "clearedAt": iso(now + timedelta(seconds=5)),
        "exceptedPeople": [],
        "reason": None,
        "clientId": str(uuid4()),
        "deviceId": "dev-bus-1",
    }
    post(client, "trip-journey-clearances", clear_base, 409)
    post(
        client,
        "trip-journey-clearances",
        {**clear_base, "exceptedPeople": [{"kind": "learner", "refId": learner_ref["refId"]}]},
        422,
    )

    # Non-leader cannot grant named exception (403); leader grants sealed exception + replay check.
    exc_body = {
        **clear_base,
        "exceptedPeople": [{"kind": "learner", "refId": learner_ref["refId"]}],
        "reason": "Stayed at campus with guardian",
        "clientId": str(uuid4()),
    }
    sign_as(client, kc, tenant=TENANT_A, email=staff2_user.email, sub=f"kc-{staff2_user.id}")
    post(client, "trip-journey-clearances", exc_body, 403)

    sign_as(client, kc, tenant=TENANT_A, email=staff1_user.email, sub=f"kc-{staff1_user.id}")
    post(client, "trip-journey-clearances", {**exc_body, "exceptedPeople": [], "reason": None}, 409)
    cleared_view = jpost(client, "trip-journey-clearances", exc_body, 201)
    assert cleared_view["checkpoints"][0]["cleared"] is True
    assert cleared_view["checkpoints"][0]["clearance"]["hasReason"] is True
    assert jpost(client, "trip-journey-clearances", exc_body, 200)["checkpoints"][0]["cleared"] is True
    post(client, "trip-journey-clearances", {**exc_body, "deviceId": "dev-other"}, 409)

    with trips_db.begin() as conn:
        stored = conn.scalar(text("SELECT reason FROM trip_journey_clearances WHERE trip_id=:t"), {"t": trip_id})
        assert stored is not None and stored.startswith("v1:")
        with pytest.raises(ProgrammingError):
            conn.execute(text("UPDATE trip_journey_marks SET status='present' WHERE trip_id=:t"), {"t": trip_id})
    with trips_db.begin() as conn, pytest.raises(ProgrammingError):
        conn.execute(text("DELETE FROM trip_journey_clearances WHERE trip_id=:t"), {"t": trip_id})

    exc_resp = client.get(API + f"trips/{trip_id}/journey/exceptions")
    assert exc_resp.status_code == 200 and exc_resp.headers["cache-control"] == "no-store"
    assert exc_resp.json()["items"][0]["reason"] == "Stayed at campus with guardian"

    manager(client, kc)
    post(client, f"trips/{trip_id}/status", {"action": "start"}, 200)

    # Later missing mark invalidates earlier clearance.
    post(
        client,
        "trip-journey-marks",
        {
            **base_mark,
            "personKind": "helper",
            "personRefId": helper_ref["refId"],
            "status": "missing",
            "recordedAt": iso(datetime.now(UTC)),
            "clientId": str(uuid4()),
        },
        201,
    )
    refreshed = client.get(API + f"trips/{trip_id}/journey").json()
    assert refreshed["checkpoints"][0]["cleared"] is False

    # Full count on bus checkpoint allows non-leader staff to clear without exception.
    bus_cp = refreshed["checkpoints"][1]
    t_now = datetime.now(UTC) - timedelta(seconds=1)
    for p in refreshed["participants"]:
        post(
            client,
            "trip-journey-marks",
            {
                "tripId": trip_id,
                "tripVersion": 1,
                "checkpointId": bus_cp["id"],
                "personKind": p["kind"],
                "personRefId": p["refId"],
                "status": "present",
                "recordedAt": iso(t_now),
                "clientId": str(uuid4()),
                "deviceId": "dev-bus-2",
            },
            201,
        )
    sign_as(client, kc, tenant=TENANT_A, email=staff2_user.email, sub=f"kc-{staff2_user.id}")
    full_clear = jpost(
        client,
        "trip-journey-clearances",
        {
            "tripId": trip_id,
            "tripVersion": 1,
            "checkpointId": bus_cp["id"],
            "clearedAt": iso(datetime.now(UTC)),
            "exceptedPeople": [],
            "reason": None,
            "clientId": str(uuid4()),
            "deviceId": "dev-bus-2",
        },
        201,
    )
    assert full_clear["checkpoints"][1]["cleared"] is True
