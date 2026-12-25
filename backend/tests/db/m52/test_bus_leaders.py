"""A provisional mark never counts until staff confirm it."""

from datetime import UTC, datetime
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import manager, post, tap
from tests.db.m52 import transport_db as transport_db
from tests.db.m60 import API, TENANT_A, grant_role_permission, revoke_role_permission, tenant_ids
from tests.fake_keycloak import FakeKeycloak


def test_student_list(client: TestClient, kc: FakeKeycloak, transport_db: Engine) -> None:
    manager(client, kc)
    with transport_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        conn.execute(
            text("""
            INSERT INTO learners(id,tenant_id,institution_id,person_id,role_profile_id,learner_number,
                admission_date,status,retention_state)
            SELECT 'm60-lrn-bus-jordan',tenant_id,institution_id,person_id,id,
                'm60-lrn-bus-jordan','2025-01-01','enrolled','active'
            FROM role_profiles WHERE person_id='per-nb-jordan' AND kind='learner' ON CONFLICT DO NOTHING
        """)
        )
        learner = conn.scalar(text("SELECT id FROM learners WHERE person_id='per-nb-jordan'"))
        assert learner
        conn.execute(
            text("""
            UPDATE transport_trips SET date=(select (now() at time zone i.time_zone)::date
            from institutions i join campuses c on c.institution_id=i.id where c.id=:campus)
            WHERE id='trip-ten-nb'
        """),
            {"campus": ids["campus"]},
        )
        grant_role_permission(conn, TENANT_A, "role-nb-learner", "m52.leader.mark")
    try:
        path = "transport-trips/trip-ten-nb/"
        post(
            client,
            "stop-assignments",
            {
                "routeId": "route-ten-nb",
                "learnerId": learner,
                "stopId": "a",
                "validFrom": "2000-01-01",
                "validTo": None,
            },
            201,
        )
        duty = client.get(API + path + "duty").json()
        owner = next(c["id"] for c in duty["candidates"] if "Robert" in c["name"])
        post(client, path + "duty", {"takerId": owner, "backupId": None}, 200)
        post(client, path + "leader", {"leaderId": learner, "minimumAge": 90}, 409)
        post(client, path + "leader", {"leaderId": learner, "minimumAge": 10}, 200)
        post(client, path + "status", tap("start"), 200)

        def student() -> None:
            sign_in(client, kc, organization=["ten-nb"], email="jordan.lee@northbridge.example.edu", sub="kc-jordan")
            client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]

        student()
        listing = client.get(API + "bus-leader-lists")
        assert listing.status_code == 200, listing.text
        rider = listing.json()["items"][0]["riders"][0]
        assert set(rider) == {"id", "name", "stop", "events"}
        body = {
            "tripId": "trip-ten-nb",
            "riderId": rider["id"],
            "event": "boarded",
            "clientId": str(uuid4()),
            "at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        }
        post(client, "bus-leader-marks", {**body, "tripId": "trip-ten-rv"}, 404)
        mark = post(client, "bus-leader-marks", body, 200)
        assert post(client, "bus-leader-marks", body, 200) == mark
        post(client, "bus-leader-marks", {**body, "clientId": str(uuid4())}, 409)
        confirm = f"bus-leader-marks/{mark['id']}/confirm"
        post(client, confirm, {"deviceId": "phone"}, 403)
        with transport_db.begin() as conn:
            assert conn.scalar(text("SELECT count(*) FROM boarding_scans WHERE trip_id='trip-ten-nb'")) == 0
        manager(client, kc)
        post(client, confirm, {"deviceId": "phone"}, 200)
        post(client, confirm, {"deviceId": "phone"}, 409)
        post(client, path + "leader", {"leaderId": None, "minimumAge": None}, 200)
        student()
        assert client.get(API + "bus-leader-lists").json()["items"] == []
        post(client, "bus-leader-marks", body, 404)
    finally:
        with transport_db.begin() as conn:
            revoke_role_permission(conn, TENANT_A, "role-nb-learner", "m52.leader.mark")
            conn.execute(text("DELETE FROM bus_leader_marks WHERE trip_id='trip-ten-nb'"))
