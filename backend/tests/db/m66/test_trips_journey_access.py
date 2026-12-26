"""M66 journey checkpoints: role, campus place (D314), tenant and stale-version isolation."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import key, manager, post
from tests.db.m60 import API, GUARDIAN, TENANT_A, TENANT_B, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import record_consent, version_input
from tests.db.m66 import trips_db as trips_db
from tests.db.m66.test_trips_journey import iso, jpost, sample_plan, setup_confirmed_trip, sign_as
from tests.fake_keycloak import FakeKeycloak


def test_journey_role_tenant_and_stale_version_isolation(
    client: TestClient, kc: FakeKeycloak, trips_db: Engine
) -> None:
    manager(client, kc)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        other_user = conn.execute(
            text("SELECT id, email FROM users WHERE tenant_id = :t ORDER BY id LIMIT 1"),
            {"t": TENANT_B},
        ).one()
    trip_id = str(setup_confirmed_trip(client, ids, trips_db)["id"])
    v1_view = jpost(client, f"trips/{trip_id}/journey/plan", sample_plan(1), 200)
    v1_cp_id = v1_view["checkpoints"][0]["id"]

    # Publishing version 2 makes version 1 checkpoints stale (409).
    post(client, f"trips/{trip_id}/versions", {**version_input(), "changeSummary": "Revised route"}, 201)
    post(client, f"trips/{trip_id}/status", {"action": "confirm"}, 409)
    risk = {"tripId": trip_id, "hazards": [{"hazard": "Road", "likelihood": 2, "severity": 3, "controls": "Pairs"}]}
    approved = post(client, "risk-assessments", risk, 201)
    post(client, f"risk-assessments/{approved['id']}/approve", {}, 200)
    record_consent(trips_db, trip_id)
    post(client, f"trips/{trip_id}/status", {"action": "confirm"}, 200)
    stale_mark = {
        "tripId": trip_id,
        "tripVersion": 1,
        "checkpointId": v1_cp_id,
        "personKind": "learner",
        "personRefId": ids["learner"],
        "status": "present",
        "recordedAt": iso(datetime.now(UTC) - timedelta(seconds=2)),
        "clientId": str(uuid4()),
        "deviceId": "dev-1",
    }
    post(client, "trip-journey-marks", stale_mark, 409)
    post(client, "trip-journey-marks", {**stale_mark, "tripVersion": 2}, 409)
    v2_view = client.get(API + f"trips/{trip_id}/journey").json()
    assert v2_view["tripVersion"] == 2 and v2_view["checkpoints"] == []

    # Guardian gets 404 on journey reads and 403 on journey writes.
    sign_in(client, kc, **GUARDIAN)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    assert client.get(API + f"trips/{trip_id}/journey").status_code == 404
    assert client.get(API + f"trips/{trip_id}/journey/exceptions").status_code == 404
    post(client, "trip-journey-marks", {**stale_mark, "tripVersion": 2}, 403)
    post(client, f"trips/{trip_id}/journey/plan", sample_plan(2), 403)

    # Another tenant gets 404 or 403 on reads and writes.
    sign_as(client, kc, tenant=TENANT_B, email=other_user.email, sub=f"kc-{other_user.id}")
    assert client.get(API + f"trips/{trip_id}/journey").status_code in (403, 404)
    assert client.post(API + f"trips/{trip_id}/journey/plan", json=sample_plan(2), headers=key()).status_code in (
        403,
        404,
    )
