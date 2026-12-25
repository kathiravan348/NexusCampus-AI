"""Assigned trip authorization and shared attendance."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import manager, post, tap
from tests.db.m52 import transport_db as transport_db
from tests.db.m60 import API, MANAGER, TEACHER, TENANT_A, grant_role_permission, revoke_role_permission, tenant_ids
from tests.fake_keycloak import FakeKeycloak


def test_duty(client: TestClient, kc: FakeKeycloak, transport_db: Engine) -> None:
    manager(client, kc)
    with transport_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        staff = {
            name: conn.scalar(
                text("""
            SELECT p.id FROM role_profiles p JOIN users u ON u.person_id=p.person_id
            WHERE p.kind='staff' AND u.email=:email ORDER BY p.id LIMIT 1
        """),
                {"email": account["email"]},
            )
            for name, account in [("owner", MANAGER), ("teacher", TEACHER)]
        }
        grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m52.attendance.take")
        conn.execute(
            text("""
            UPDATE transport_trips SET driver_staff_profile_id=:d,
                date=(select (now() at time zone i.time_zone)::date from institutions i
                join campuses c on c.institution_id=i.id where c.id=:campus)
            WHERE id='trip-ten-nb'
        """),
            {"d": staff["teacher"], "campus": ids["campus"]},
        )
    try:
        duty = "transport-trips/trip-ten-nb/duty"
        order = {"takerId": staff["owner"], "backupId": staff["teacher"]}
        post(client, duty, {**order, "backupId": staff["owner"]}, 409)
        post(client, duty, {**order, "backupId": "unknown"}, 404)
        post(client, duty, order, 200)
        post(
            client,
            "stop-assignments",
            {
                "routeId": "route-ten-nb",
                "learnerId": ids["learner"],
                "stopId": "a",
                "validFrom": "2000-01-01",
                "validTo": None,
            },
            201,
        )
        post(client, "transport-trips/trip-ten-nb/status", tap("start"), 200)
        sign_in(client, kc, **TEACHER)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        duties = client.get(API + "bus-duties").json()["items"]
        assert len(duties) == 1 and duties[0]["id"] == "trip-ten-nb"
        assert set(duties[0]["riders"][0]) == {"learnerId", "name", "stopId", "stop", "marks"}
        path = "bus-duty-scans"
        mark = {
            "tripId": "trip-ten-nb",
            "learnerId": ids["learner"],
            "stopId": "a",
            "event": "boarded",
            "method": "manual",
            "at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
            "clientId": str(uuid4()),
            "deviceId": "handset",
        }
        post(client, path, {**mark, "tripId": "trip-ten-rv"}, 404)
        post(client, path, {**mark, "stopId": "b"}, 404)
        post(
            client,
            path,
            {**mark, "at": (datetime.now(UTC) - timedelta(days=1)).isoformat().replace("+00:00", "Z")},
            409,
        )
        first = post(client, path, mark, 201)
        assert post(client, path, mark, 200) == first
        assert first["recordedByStaffProfileId"] == staff["teacher"]
        marks = client.get(API + "bus-duties").json()["items"][0]["riders"][0]["marks"]
        assert marks[0]["event"] == "boarded" and marks[0]["staffName"]
        assert "phone" not in marks[0]
        post(client, path, {**mark, "clientId": str(uuid4()), "deviceId": "other"}, 409)
        manager(client, kc)
        post(client, "boarding-scans", {**mark, "clientId": str(uuid4())}, 409)
        post(client, duty, {"takerId": None, "backupId": None}, 200)
        sign_in(client, kc, **TEACHER)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        assert client.get(API + "bus-duties").json()["items"] == []
        post(client, path, mark, 404)
    finally:
        with transport_db.begin() as conn:
            revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m52.attendance.take")
