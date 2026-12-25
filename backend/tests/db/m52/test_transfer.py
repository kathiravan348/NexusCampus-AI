from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.modules.m52.transfer import Manifest
from tests.db.m52 import manager, post, tap
from tests.db.m52 import transport_db as transport_db
from tests.db.m60 import API, GUARDIAN, TENANT_A, tenant_ids
from tests.fake_keycloak import FakeKeycloak


def test_transfer(client: TestClient, kc: FakeKeycloak, transport_db: Engine) -> None:
    manager(client, kc)
    with transport_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        conn.execute(
            text("""
            UPDATE transport_trips SET date=(select (now() at time zone i.time_zone)::date
            from institutions i join campuses c on c.institution_id=i.id where c.id=:campus)
            WHERE id='trip-ten-nb'
        """),
            {"campus": ids["campus"]},
        )
    path = "transport-trips/trip-ten-nb/"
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
    duty = client.get(API + path + "duty").json()
    owner = next(c["id"] for c in duty["candidates"] if "Robert" in c["name"])
    assert client.get(API + path + "clearance").status_code == 404
    post(client, path + "duty", {"takerId": owner, "backupId": None}, 200)
    now = datetime.now(UTC)
    post(client, path + "status", tap("start", at=now - timedelta(minutes=5)), 200)
    with transport_db.begin() as conn:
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
        conn.execute(
            text("""INSERT INTO vehicles(id,tenant_id,plate,seats,kind,active)
            VALUES('spare','ten-nb','SP1',10,'bus',true)""")
        )
        conn.execute(
            text("""INSERT INTO driver_assignments(id,tenant_id,vehicle_id,driver_staff_profile_id,valid_from)
            VALUES('crew','ten-nb','spare',:owner,'2000-01-01')"""),
            {"owner": owner},
        )
    choice = {"assignmentId": "crew"}
    post(client, path + "breakdown", {"assignmentId": "absent"}, 409)
    with transport_db.begin() as conn:
        conn.execute(
            text("""INSERT INTO transport_trips (id,tenant_id,route_id,vehicle_id,date,status)
            SELECT 'already-busy',tenant_id,route_id,'spare',date,'scheduled' FROM transport_trips
             WHERE id='trip-ten-nb'""")
        )
    post(client, path + "breakdown", choice, 409)
    with transport_db.begin() as conn:
        conn.execute(text("UPDATE transport_trips SET status='cancelled' WHERE id='already-busy'"))
        conn.execute(text("UPDATE vehicles SET active=false WHERE id='spare'"))
    post(client, path + "breakdown", choice, 409)
    with transport_db.begin() as conn:
        conn.execute(text("UPDATE vehicles SET active=true WHERE id='spare'"))
    assert client.get(API + path + "breakdown").json()["choices"][0]["plate"] == "SP1"
    assert post(client, path + "breakdown", choice, 200)["replacement"] == "SP1"
    post(client, path + "breakdown", choice, 409)
    scan = {
        "tripId": "trip-ten-nb",
        "learnerId": ids["learner"],
        "event": "boarded",
        "stopId": "a",
        "method": "manual",
        "at": now.isoformat().replace("+00:00", "Z"),
        "clientId": str(uuid4()),
        "deviceId": "bus",
    }
    post(client, "boarding-scans", scan, 201)
    view = client.get(API + path + "transfer").json()
    assert not view["choices"] and len(view["riders"]) == 1 and not view["riders"][0]["transferred"]
    body = {
        "tripId": "trip-ten-nb",
        "learnerId": ids["learner"],
        "clientId": str(uuid4()),
        "at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
    }
    post(
        client,
        "boarding-scans",
        {
            **scan,
            "event": "alighted",
            "clientId": str(uuid4()),
            "at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        },
        201,
    )
    post(client, path + "status", tap("end", delayMinutes=None), 200)
    assert client.get(API + path + "clearance").json()["remaining"]
    for _ in range(2):
        assert Manifest.model_validate(post(client, "bus-transfers", body, 200)).riders[0].transferred
    post(client, "bus-transfers", {**body, "clientId": str(uuid4())}, 409)
    assert not client.get(API + path + "clearance").json()["remaining"]
    with transport_db.begin() as conn:
        assert (
            conn.scalar(text("SELECT count(*) FROM domain_events_outbox WHERE event_type='m52.busTransfer.sent'")) == 1
        )
