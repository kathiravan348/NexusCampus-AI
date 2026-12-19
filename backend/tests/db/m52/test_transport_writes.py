"""Catalogue writes, clashes, replay and transitions."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import IntegrityError

from tests.db.m52 import key, manager, post
from tests.db.m52 import transport_db as transport_db
from tests.db.m60 import API, MANAGER, TENANT_A, tenant_ids
from tests.fake_keycloak import FakeKeycloak


def test_catalogue(client: TestClient, kc: FakeKeycloak, transport_db: Engine) -> None:
    manager(client, kc)
    with transport_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
    stops = [
        {"id": "x", "name": "A", "order": 1, "scheduledTime": "08:00", "latitude": 10, "longitude": 20},
        {"id": "y", "name": "B", "order": 2, "scheduledTime": "08:10", "latitude": 10, "longitude": 20},
    ]
    route = {
        "campusId": ids["campus"],
        "code": "R2",
        "name": "New route",
        "direction": "to_campus",
        "stops": stops,
        "active": True,
    }
    assert client.post(API + "transport-routes", json=route).status_code == 422
    headers = key()
    response = client.post(API + "transport-routes", json=route, headers=headers)
    assert response.status_code == 201, response.text
    created = response.json()
    assert client.post(API + "transport-routes", json=route, headers=headers).json() == created
    post(client, "transport-routes", route, 409)
    rid = created["id"]
    response = client.patch(API + f"transport-routes/{rid}", json={**route, "name": "New name"}, headers=key())
    assert response.status_code == 200, response.text
    swapped = [
        {**stops[0], "order": 2, "scheduledTime": "08:10"},
        {**stops[1], "order": 1, "scheduledTime": "08:00"},
    ]
    response = client.patch(API + f"transport-routes/{rid}", json={**route, "stops": swapped}, headers=key())
    assert response.status_code == 200, response.text
    assert [stop["id"] for stop in response.json()["stops"]] == ["y", "x"]
    vehicle = {
        "plate": "AB13",
        "seats": 20,
        "kind": "minibus",
        "trackerProvider": None,
        "fitnessCertificateExpiresOn": None,
        "active": True,
    }
    row = post(client, "vehicles", vehicle, 201)
    post(client, "vehicles", vehicle, 409)
    response = client.patch(API + f"vehicles/{row['id']}", json={**vehicle, "active": False}, headers=key())
    assert response.status_code == 200, response.text
    driver = {
        "vehicleId": row["id"],
        "driverStaffProfileId": ids["staff1"],
        "attendantStaffProfileId": None,
        "validFrom": "2020-01-01",
        "validTo": None,
    }
    driver_row = post(client, "driver-assignments", driver, 201)
    for change in ("attendant_staff_profile_id = driver_staff_profile_id", "valid_to = valid_from - 1"):
        with pytest.raises(IntegrityError), transport_db.begin() as conn:
            conn.execute(
                text(f"UPDATE driver_assignments SET {change} WHERE id = :id"),  # noqa: S608
                {"id": driver_row["id"]},
            )
    post(client, "driver-assignments", {**driver, "driverStaffProfileId": ids["learner_rp"]}, 404)
    post(client, "driver-assignments", {**driver, "attendantStaffProfileId": ids["staff1"]}, 422)
    with transport_db.begin() as conn:
        inactive = conn.scalar(
            text("""
                SELECT p.id FROM role_profiles p JOIN users u ON u.tenant_id = p.tenant_id
                WHERE p.tenant_id = 'ten-nb' AND p.kind = 'staff' AND p.status = 'active'
                    AND u.email = :email AND p.person_id <> u.person_id LIMIT 1
            """),
            {"email": MANAGER["email"]},
        )
        assert inactive is not None
        conn.execute(text("UPDATE role_profiles SET status = 'inactive' WHERE id = :id"), {"id": inactive})
    try:
        post(client, "driver-assignments", {**driver, "driverStaffProfileId": inactive}, 409)
    finally:
        with transport_db.begin() as conn:
            conn.execute(text("UPDATE role_profiles SET status = 'active' WHERE id = :id"), {"id": inactive})
    assignment = {
        "learnerId": ids["learner"],
        "routeId": rid,
        "stopId": "x",
        "validFrom": "2020-01-01",
        "validTo": None,
    }
    assigned = post(client, "stop-assignments", assignment, 201)
    post(client, "stop-assignments", assignment, 409)
    response = client.patch(
        API + f"transport-routes/{rid}", json={**route, "stops": [{**stops[0], "id": "z"}, stops[1]]}, headers=key()
    )
    assert response.status_code == 409
    post(client, f"stop-assignments/{assigned['id']}/end", {}, 200)
    post(client, f"stop-assignments/{assigned['id']}/end", {}, 409)
    post(client, "route-suggestions/route-ten-nb/decide", {"decision": "accepted"}, 200)
    post(client, "route-suggestions/route-ten-nb/decide", {"decision": "rejected"}, 409)
    with transport_db.begin() as conn:
        staff = list(
            conn.scalars(
                text("""
                    UPDATE role_profiles SET status = 'inactive' WHERE tenant_id = 'ten-nb' AND kind = 'staff'
                    AND status = 'active' AND person_id = (SELECT person_id FROM users WHERE email = :email)
                    RETURNING id
                """),
                {"email": MANAGER["email"]},
            )
        )
    try:
        assert staff
        post(client, "vehicles", {**vehicle, "plate": "AB14"}, 403)
    finally:
        with transport_db.begin() as conn:
            for staff_id in staff:
                conn.execute(text("UPDATE role_profiles SET status = 'active' WHERE id = :id"), {"id": staff_id})
