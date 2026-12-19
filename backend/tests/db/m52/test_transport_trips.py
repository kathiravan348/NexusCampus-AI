"""Trip transitions, scan replay and delay alert rules."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from tests.db.auth_fixtures import sign_in
from tests.db.m52 import manager, post
from tests.db.m52 import transport_db as transport_db
from tests.db.m60 import API, GUARDIAN, TEACHER, TENANT_A, grant_role_permission, revoke_role_permission, tenant_ids
from tests.fake_keycloak import FakeKeycloak


def test_trips(client: TestClient, kc: FakeKeycloak, transport_db: Engine) -> None:
    manager(client, kc)
    with transport_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        conn.execute(
            text("""
            INSERT INTO transport_trips (id, tenant_id, route_id, vehicle_id, date, status)
            VALUES ('trip-cancel', 'ten-nb', 'route-ten-nb', 'vehicle-ten-nb', current_date, 'scheduled')
            """)
        )
        conn.execute(
            text("""
                INSERT INTO guardian_relationships
                    (id, tenant_id, guardian_person_id, learner_person_id, kind, parental_responsibility,
                     lives_with_learner, contact_priority, pickup_right, effective_from)
                SELECT 'm52-trip-relationship', l.tenant_id, u.person_id, l.person_id, 'parent', true,
                    true, 1, 'not_allowed', '2000-01-01'
                FROM learners l JOIN users u ON u.tenant_id = l.tenant_id AND u.email = :email
                WHERE l.id = :learner ON CONFLICT DO NOTHING
            """),
            {"email": GUARDIAN["email"], "learner": ids["learner"]},
        )
    trip = "trip-ten-nb"
    status = f"transport-trips/{trip}/status"
    scan = {
        "tripId": trip,
        "learnerId": ids["learner"],
        "stopId": "a",
        "event": "boarded",
        "method": "qr",
        "at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "clientId": str(uuid4()),
        "deviceId": "bus-device",
    }
    post(client, status, {"action": "end", "delayMinutes": None}, 409)
    assert client.post(API + "boarding-scans", json=scan).status_code == 409
    post(client, status, {"action": "start"}, 200)
    post(client, status, {"action": "start"}, 409)
    assert client.post(API + "boarding-scans", json=scan).status_code == 409
    post(
        client,
        "stop-assignments",
        {
            "learnerId": ids["learner"],
            "routeId": "route-ten-nb",
            "stopId": "a",
            "validFrom": "2000-01-01",
            "validTo": None,
        },
        201,
    )
    assert client.post(API + "boarding-scans", json={**scan, "stopId": "missing"}).status_code == 404
    response = client.post(API + "boarding-scans", json=scan)
    assert response.status_code == 201, response.text
    replay = client.post(API + "boarding-scans", json=scan)
    assert replay.status_code == 200
    assert replay.json() == response.json()
    assert client.post(API + "boarding-scans", json={**scan, "deviceId": "other"}).status_code == 409
    older = client.post(
        API + "boarding-scans",
        json={
            **scan,
            "at": (datetime.now(UTC) - timedelta(hours=1)).isoformat().replace("+00:00", "Z"),
            "clientId": str(uuid4()),
        },
    )
    assert older.status_code == 201, older.text
    with transport_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO stop_assignments
                    (id, tenant_id, learner_id, route_id, stop_id, valid_from, valid_to, created_at)
                VALUES ('m52-ended-assignment', 'ten-nb', :learner, 'route-ten-nb', 'b',
                    '2000-01-01', current_date, now())
            """),
            {"learner": ids["learner"]},
        )
        expected = conn.scalar(
            text("""
                SELECT count(DISTINCT guardian_person_id) FROM guardian_relationships
                WHERE learner_person_id = (SELECT person_id FROM learners WHERE id = :learner)
                    AND tenant_id = 'ten-nb'
            """),
            {"learner": ids["learner"]},
        )
    assert expected and expected >= 1
    alert = {"tripId": trip, "delayMinutes": 10, "message": "Traffic"}
    assert post(client, "delay-alerts", alert, 201)["recipients"] == expected
    post(client, status, {"action": "end", "delayMinutes": 10}, 200)
    post(client, "delay-alerts", alert, 409)
    assert client.post(API + "boarding-scans", json={**scan, "clientId": str(uuid4())}).status_code == 409
    post(client, "transport-trips/trip-ten-rv/status", {"action": "start"}, 404)
    post(client, "transport-trips/trip-cancel/status", {"action": "cancel"}, 200)
    post(client, "transport-trips/trip-cancel/status", {"action": "start"}, 409)
    for sql in (
        "UPDATE boarding_scans SET event = 'absent' WHERE trip_id = 'trip-ten-nb'",
        "DELETE FROM boarding_scans WHERE trip_id = 'trip-ten-nb'",
        "TRUNCATE boarding_scans",
    ):
        with pytest.raises(DBAPIError, match="append-only"), transport_db.begin() as conn:
            conn.execute(text(sql))
    for sql in (
        "UPDATE delay_alerts SET recipients = -1 WHERE trip_id = 'trip-ten-nb'",
        "UPDATE delay_alerts SET delay_minutes = 0 WHERE trip_id = 'trip-ten-nb'",
        "UPDATE delay_alerts SET message = '' WHERE trip_id = 'trip-ten-nb'",
        "UPDATE stop_assignments SET valid_to = valid_from - 1 WHERE route_id = 'route-ten-nb'",
        "UPDATE transport_trips SET ended_at = started_at - interval '1 second' WHERE id = 'trip-ten-nb'",
    ):
        with pytest.raises(IntegrityError), transport_db.begin() as conn:
            conn.execute(text(sql))
    for event, method in (("other", "qr"), ("boarded", "other")):
        with pytest.raises(IntegrityError), transport_db.begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO boarding_scans
                        (id, tenant_id, trip_id, learner_id, stop_id, event, method, at, client_id,
                         device_id, recorded_by_staff_profile_id)
                    VALUES ('m52-invalid-scan', 'ten-nb', 'trip-ten-nb', :learner, 'a', :event, :method,
                            now(), :client_id, 'bus-device', :staff)
                """),
                {
                    "learner": ids["learner"],
                    "staff": ids["staff1"],
                    "event": event,
                    "method": method,
                    "client_id": uuid4(),
                },
            )
    sign_in(client, kc, **GUARDIAN)
    scans = client.get(API + "boarding-scans", params={"tripId": trip, "learnerId": ids["learner"]}).json()["items"]
    assert [row["id"] for row in scans] == [response.json()["id"], older.json()["id"]]
    assert client.get(API + "delay-alerts?tripId=trip-ten-nb").json()["total"] == 1
    assert client.get(API + "delay-alerts?tripId=trip-ten-rv").json()["total"] == 0
    with transport_db.begin() as conn:
        already_granted = conn.scalar(
            text("""
                SELECT EXISTS (SELECT 1 FROM role_permissions WHERE tenant_id = 'ten-nb'
                    AND role_id = 'role-nb-teacher' AND permission_code = 'm52.boarding.record')
            """)
        )
        revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m52.boarding.record")
    try:
        sign_in(client, kc, **TEACHER)
        assert client.get(API + "boarding-scans").json()["total"] == 0
        with transport_db.begin() as conn:
            grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m52.boarding.record")
        sign_in(client, kc, **TEACHER)
        assert client.get(API + "boarding-scans").json()["total"] == 2
        assert client.get(API + "delay-alerts").json()["total"] == 1
        assert client.get(API + "transport-trips/trip-ten-nb/positions").json()["total"] == 1
    finally:
        with transport_db.begin() as conn:
            if already_granted:
                grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m52.boarding.record")
            else:
                revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m52.boarding.record")
