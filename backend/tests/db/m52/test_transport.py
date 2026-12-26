"""Transport reads and database privilege checks."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m52 import manager
from tests.db.m52 import transport_db as transport_db
from tests.db.m60 import API, GUARDIAN, TEACHER, TENANT_A, grant_role_permission, tenant_ids
from tests.fake_keycloak import FakeKeycloak


def test_reads(client: TestClient, kc: FakeKeycloak, transport_db: Engine) -> None:
    manager(client, kc)
    for path, query, count in (
        ("transport-routes", "direction=to_campus", 1),
        ("vehicles", "active=true", 1),
        ("transport-trips", "status=scheduled", 1),
        ("transport-trips/trip-ten-nb/positions", "", 1),
        ("stop-assignments", "routeId=route-ten-nb", 0),
        ("boarding-scans", "tripId=trip-ten-nb", 0),
        ("delay-alerts", "tripId=trip-ten-nb", 0),
        ("driver-assignments", "vehicleId=vehicle-ten-nb", 0),
        ("route-suggestions", "decision=pending", 1),
    ):
        response = client.get(API + path + ("?" + query if query else ""))
        assert response.status_code == 200, response.text
        assert response.json()["total"] == count
    for query in (
        "transport-routes?active=maybe",
        "vehicles?active=1",
        "transport-trips?date=2026-02-30",
        "route-suggestions?kind=unknown",
        "boarding-scans?learnerId=",
    ):
        assert client.get(API + query).status_code == 422
    assert client.get(API + "transport-trips/trip-ten-rv/positions").status_code == 404
    assert client.get(API + "transport-trips?routeId=route-ten-rv").json()["total"] == 0
    assert [row["order"] for row in client.get(API + "transport-routes").json()["items"][0]["stops"]] == [1, 2]
    with transport_db.begin() as conn:
        removed = list(
            conn.scalars(
                text("""
                    DELETE FROM role_permissions WHERE tenant_id = 'ten-nb' AND role_id = 'role-nb-teacher'
                    AND permission_code LIKE 'm52.%' RETURNING permission_code
                """)
            )
        )
    try:
        sign_in(client, kc, **TEACHER)
        assert client.get(API + "transport-routes").status_code == 403
    finally:
        with transport_db.begin() as conn:
            for permission in removed:
                grant_role_permission(conn, TENANT_A, "role-nb-teacher", permission)


def test_guardian_scope(client: TestClient, kc: FakeKeycloak, transport_db: Engine) -> None:
    with transport_db.begin() as conn:
        conn.execute(text("UPDATE vehicles SET active = false WHERE id = 'vehicle-ten-nb'"))
        conn.execute(text("UPDATE transport_routes SET active = false WHERE id = 'route-ten-nb'"))
        conn.execute(
            text("""
                INSERT INTO transport_routes (id, tenant_id, campus_id, code, name, direction, active)
                SELECT 'route-other', tenant_id, campus_id, 'R2', 'Other route', direction, false
                FROM transport_routes WHERE id = 'route-ten-nb'
            """)
        )
        conn.execute(
            text("""
                INSERT INTO transport_trips (id, tenant_id, route_id, vehicle_id, date, status)
                VALUES ('trip-other', 'ten-nb', 'route-other', 'vehicle-ten-nb', current_date, 'scheduled')
            """)
        )
    sign_in(client, kc, **GUARDIAN)
    assert client.get(API + "vehicles").json()["total"] == 0
    assert client.get(API + "transport-routes").json()["total"] == 0
    assert client.get(API + "transport-trips").json()["total"] == 2
    assert client.get(API + "transport-trips/trip-ten-nb/positions").status_code == 404
    assert client.get(API + "driver-assignments").status_code == 403
    assert client.get(API + "route-suggestions").status_code == 403
    with transport_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        conn.execute(
            text("""
                INSERT INTO guardian_relationships
                    (id, tenant_id, guardian_person_id, learner_person_id, kind, parental_responsibility,
                     lives_with_learner, contact_priority, pickup_right, effective_from)
                SELECT 'm52-test-relationship', l.tenant_id, u.person_id, l.person_id, 'parent', true,
                    true, 1, 'not_allowed', '2000-01-01'
                FROM learners l JOIN users u ON u.tenant_id = l.tenant_id AND u.email = :email
                WHERE l.id = :learner
                ON CONFLICT DO NOTHING
            """),
            {"email": GUARDIAN["email"], "learner": ids["learner"]},
        )
        conn.execute(
            text("""
                INSERT INTO stop_assignments (id, tenant_id, learner_id, route_id, stop_id, valid_from, created_at)
                VALUES ('m52-guardian-stop', 'ten-nb', :learner, 'route-ten-nb', 'a', '2000-01-01', now())
            """),
            {"learner": ids["learner"]},
        )
    try:
        assert client.get(API + "stop-assignments").json()["total"] == 1
        # Assigned, but the trip has not started: the running trip is covered in test_bus_map.py.
        assert client.get(API + "transport-trips/trip-ten-nb/positions").status_code == 404
        assert client.get(API + "transport-trips/trip-other/positions").status_code == 404
        assert client.get(API + "transport-trips/trip-ten-rv/positions").status_code == 404
        with transport_db.begin() as conn:
            conn.execute(
                text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-nb' AND module_id = 'M52'")
            )
        manager(client, kc)
        response = client.get(API + "vehicles")
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "module_disabled"
    finally:
        with transport_db.begin() as conn:
            conn.execute(text("DELETE FROM guardian_relationships WHERE id = 'm52-test-relationship'"))
            conn.execute(
                text("UPDATE entitlements SET enabled = true WHERE tenant_id = 'ten-nb' AND module_id = 'M52'")
            )


def test_database_privileges(test_db: DbUrls, transport_db: Engine) -> None:
    engine = create_engine(test_db.app_url)
    try:
        for sql in (
            "UPDATE boarding_scans SET event = 'absent'",
            "DELETE FROM boarding_scans",
            "TRUNCATE boarding_scans",
            "INSERT INTO vehicle_positions SELECT * FROM vehicle_positions",
            "INSERT INTO route_suggestions SELECT * FROM route_suggestions",
            "DELETE FROM transport_routes",
            "DELETE FROM vehicles",
            "DELETE FROM driver_assignments",
            "DELETE FROM stop_assignments",
            "DELETE FROM transport_trips",
            "DELETE FROM delay_alerts",
            "DELETE FROM vehicle_positions",
            "DELETE FROM route_suggestions",
        ):
            with pytest.raises(DBAPIError), engine.begin() as conn:
                conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
                conn.execute(text(sql))
        with engine.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
            assert conn.scalar(text("SELECT count(*) FROM vehicles")) == 1
        with transport_db.begin() as conn:
            assert (
                conn.scalar(
                    text("""
                        SELECT count(*) FROM information_schema.columns
                        WHERE table_name = 'vehicle_positions' AND column_name LIKE '%learner%'
                    """)
                )
                == 0
            )
    finally:
        engine.dispose()


def test_catalogue_filters_and_order(client: TestClient, kc: FakeKeycloak, transport_db: Engine) -> None:
    manager(client, kc)
    with transport_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        conn.execute(
            text("""
                INSERT INTO transport_routes (id, tenant_id, campus_id, code, name, direction, active)
                VALUES ('route-other', 'ten-nb', :campus, 'A1', 'Other route', 'from_campus', false)
            """),
            {"campus": ids["campus"]},
        )
        conn.execute(
            text("""
                INSERT INTO transport_route_stops
                    (tenant_id, route_id, id, name, stop_order, scheduled_time, latitude, longitude)
                VALUES ('ten-nb', 'route-other', 'b', 'B', 2, '08:20', 10, 20),
                    ('ten-nb', 'route-other', 'a', 'A', 1, '08:00', 10, 20)
            """)
        )
        conn.execute(
            text("""
                INSERT INTO vehicles (id, tenant_id, plate, seats, kind, active)
                VALUES ('vehicle-other', 'ten-nb', 'AA12', 40, 'bus', false)
            """)
        )
        conn.execute(
            text("""
                INSERT INTO transport_trips (id, tenant_id, route_id, vehicle_id, date, status)
                VALUES ('trip-other', 'ten-nb', 'route-other', 'vehicle-other', '2000-01-01', 'cancelled')
            """)
        )
        conn.execute(
            text("""
                INSERT INTO route_suggestions (id, tenant_id, route_id, kind, summary, reasons, decision, created_at)
                VALUES ('suggestion-other', 'ten-nb', 'route-other', 'delay_prediction', 'Delay',
                    ARRAY['Traffic'], 'pending', '2000-01-01T00:00:00Z')
            """)
        )
    routes = client.get(API + "transport-routes", params={"campusId": ids["campus"]}).json()["items"]
    assert [row["code"] for row in routes] == ["A1", "R1"]
    assert [stop["order"] for stop in routes[0]["stops"]] == [1, 2]
    assert client.get(API + "transport-routes?direction=from_campus&active=false").json()["total"] == 1
    assert client.get(API + "transport-routes?campusId=unknown").json()["total"] == 0
    vehicles = client.get(API + "vehicles").json()["items"]
    assert [row["plate"] for row in vehicles] == ["AA12", "AB12"]
    assert client.get(API + "vehicles?active=false").json()["total"] == 1
    trips = client.get(API + "transport-trips").json()["items"]
    assert [row["id"] for row in trips] == ["trip-ten-nb", "trip-other"]
    assert client.get(API + "transport-trips?date=2000-01-01&status=cancelled").json()["total"] == 1
    suggestions = client.get(API + "route-suggestions").json()["items"]
    assert [row["id"] for row in suggestions] == ["route-ten-nb", "suggestion-other"]
    assert all(row["aiGenerated"] for row in suggestions)
    assert client.get(API + "route-suggestions?kind=delay_prediction").json()["total"] == 1


def test_database_checks(transport_db: Engine) -> None:
    for sql in (
        "UPDATE transport_routes SET code = 'lower' WHERE id = 'route-ten-nb'",
        "UPDATE transport_routes SET name = '  ' WHERE id = 'route-ten-nb'",
        "UPDATE transport_routes SET direction = 'other' WHERE id = 'route-ten-nb'",
        "UPDATE transport_route_stops SET stop_order = 0 WHERE route_id = 'route-ten-nb'",
        "UPDATE transport_route_stops SET name = '' WHERE route_id = 'route-ten-nb'",
        "UPDATE transport_route_stops SET scheduled_time = '24:00' WHERE route_id = 'route-ten-nb'",
        "UPDATE transport_route_stops SET latitude = 91 WHERE route_id = 'route-ten-nb'",
        "UPDATE transport_route_stops SET longitude = -181 WHERE route_id = 'route-ten-nb'",
        "UPDATE vehicles SET plate = 'bad' WHERE id = 'vehicle-ten-nb'",
        "UPDATE vehicles SET seats = 3 WHERE id = 'vehicle-ten-nb'",
        "UPDATE vehicles SET kind = 'train' WHERE id = 'vehicle-ten-nb'",
        "UPDATE vehicles SET tracker_provider = ' ' WHERE id = 'vehicle-ten-nb'",
        "UPDATE transport_trips SET status = 'unknown' WHERE id = 'trip-ten-nb'",
        "UPDATE transport_trips SET status = 'running' WHERE id = 'trip-ten-nb'",
        "UPDATE transport_trips SET ended_at = now() WHERE id = 'trip-ten-nb'",
        "UPDATE transport_trips SET delay_minutes = -1 WHERE id = 'trip-ten-nb'",
        "UPDATE vehicle_positions SET speed_kph = 201 WHERE trip_id = 'trip-ten-nb'",
        "UPDATE vehicle_positions SET latitude = -91 WHERE trip_id = 'trip-ten-nb'",
        "UPDATE vehicle_positions SET longitude = 181 WHERE trip_id = 'trip-ten-nb'",
        "UPDATE route_suggestions SET kind = 'other' WHERE id = 'route-ten-nb'",
        "UPDATE route_suggestions SET summary = '' WHERE id = 'route-ten-nb'",
        "UPDATE route_suggestions SET reasons = ARRAY[]::text[] WHERE id = 'route-ten-nb'",
        "UPDATE route_suggestions SET reasons = ARRAY[' '] WHERE id = 'route-ten-nb'",
        "UPDATE route_suggestions SET reasons = ARRAY[NULL]::text[] WHERE id = 'route-ten-nb'",
        "UPDATE route_suggestions SET decision = 'accepted' WHERE id = 'route-ten-nb'",
        "UPDATE route_suggestions SET decided_at = now() WHERE id = 'route-ten-nb'",
    ):
        with pytest.raises(IntegrityError), transport_db.begin() as conn:
            conn.execute(text(sql))
