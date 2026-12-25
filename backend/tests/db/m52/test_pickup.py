"""One-day pickup checks."""

from datetime import UTC, datetime
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.modules.m52 import pickup
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import manager, post, tap
from tests.db.m52 import transport_db as transport_db
from tests.db.m60 import API, GUARDIAN, TENANT_A, tenant_ids
from tests.fake_keycloak import FakeKeycloak

TRIP = "transport-trips/trip-ten-nb/status"


def test_pickup(client: TestClient, kc: FakeKeycloak, transport_db: Engine, monkeypatch: pytest.MonkeyPatch) -> None:
    manager(client, kc)
    with transport_db.begin() as conn:
        learner = tenant_ids(conn, TENANT_A)["learner"]
        conn.execute(
            text("""
                INSERT INTO guardian_relationships
                    (id, tenant_id, guardian_person_id, learner_person_id, kind, parental_responsibility,
                     lives_with_learner, contact_priority, pickup_right, effective_from)
                SELECT 'm52-trip-relationship', l.tenant_id, u.person_id, l.person_id, 'parent', true,
                    true, 1, 'allowed', '2000-01-01'
                FROM learners l JOIN users u ON u.tenant_id = l.tenant_id AND u.email = :email
                WHERE l.id = :learner ON CONFLICT DO NOTHING
            """),
            {"email": GUARDIAN["email"], "learner": learner},
        )
    stop = {"learnerId": learner, "routeId": "route-ten-nb", "stopId": "a", "validFrom": "2000-01-01", "validTo": None}
    post(client, "stop-assignments", stop, 201)
    with transport_db.begin() as conn:
        conn.execute(text("UPDATE transport_routes SET direction='from_campus' WHERE id='route-ten-nb'"))
        conn.execute(
            text("""UPDATE transport_trips SET date=(select (now() at time zone i.time_zone)::date
            from institutions i join campuses c on c.institution_id=i.id where c.id=:campus)
            WHERE id='trip-ten-nb'"""),
            tenant_ids(conn, TENANT_A),
        )
        zone = ZoneInfo(
            conn.execute(
                text(
                    "SELECT i.time_zone FROM institutions i JOIN campuses c ON c.institution_id=i.id WHERE c.id=:campus"
                ),
                tenant_ids(conn, TENANT_A),
            ).scalar_one()
        )
    now = datetime.now(zone)
    path = "transport-trips/trip-ten-nb/"
    duty = client.get(API + path + "duty").json()
    owner = next(c["id"] for c in duty["candidates"] if "Robert" in c["name"])
    post(client, path + "duty", {"takerId": owner, "backupId": None}, 200)
    root = "bus-pickups/"
    body = {"tripId": "trip-ten-nb", "learnerId": learner}
    sign_in(client, kc, **GUARDIAN)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    monkeypatch.setattr(pickup, "_clock", lambda: now.replace(hour=8, minute=0, second=0))
    post(client, root + "family", body, 404)
    monkeypatch.setattr(pickup, "_clock", lambda: now.replace(hour=7, minute=59))
    assert client.get(API + root + "family").json()["total"] == 1
    with transport_db.begin() as conn:
        conn.execute(text("UPDATE transport_trips SET status='running',started_at=now() WHERE id='trip-ten-nb'"))
    post(client, root + "family", body, 404)
    with transport_db.begin() as conn:
        conn.execute(text("UPDATE transport_trips SET status='scheduled',started_at=NULL WHERE id='trip-ten-nb'"))
    post(client, root + "school", body, 403)
    assert post(client, root + "family", body, 200)["requested"]
    post(client, root + "family", body, 409)
    manager(client, kc)
    with transport_db.begin() as conn:
        conn.execute(
            text("UPDATE guardian_relationships SET pickup_right='not_allowed' WHERE id='m52-trip-relationship'")
        )
    post(client, root + "school", body, 404)
    with transport_db.begin() as conn:
        conn.execute(text("UPDATE guardian_relationships SET pickup_right='allowed' WHERE id='m52-trip-relationship'"))
    post(client, root + "bus", body, 404)
    post(client, root + "gate", body, 404)
    assert post(client, root + "school", body, 200)["approved"]
    post(client, path + "status", tap("start"), 200)
    post(
        client,
        "boarding-scans",
        {
            **body,
            "at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
            "method": "manual",
            "event": "boarded",
            "deviceId": "bus",
            "clientId": str(uuid4()),
            "stopId": "a",
        },
        201,
    )
    bus = post(client, root + "bus", body, 200)
    assert bus["boarded"] and bus["bus"] and not bus["gate"]
    assert post(client, root + "gate", body, 200)["gate"]
    post(client, root + "gate", body, 409)
    post(client, path + "status", tap("end", delayMinutes=None), 200)
    assert client.get(API + root + "gate").json()["total"] == 0
