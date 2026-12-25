from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.m52 import manager, post, tap
from tests.db.m52 import transport_db as transport_db
from tests.db.m60 import API, TENANT_A, tenant_ids
from tests.fake_keycloak import FakeKeycloak


def test_inspection(client: TestClient, kc: FakeKeycloak, transport_db: Engine) -> None:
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
    try:
        path = "transport-trips/trip-ten-nb/"
        target = "bus-inspections"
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
        post(client, path + "status", tap("end", at=now - timedelta(minutes=1), delayMinutes=None), 200)

        def inspect(count: int) -> dict[str, object]:
            return {
                "tripId": "trip-ten-nb",
                "at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
                "inspectedEmpty": True,
                "scanCount": count,
                "clientId": str(uuid4()),
            }

        first = inspect(0)
        post(client, target, {**first, "inspectedEmpty": False}, 422)
        assert post(client, target, first, 200)["cleared"]
        assert post(client, target, first, 200)["cleared"]

        def scan(event: str, minutes: int) -> None:
            post(
                client,
                "boarding-scans",
                {
                    "tripId": "trip-ten-nb",
                    "learnerId": ids["learner"],
                    "stopId": "a",
                    "method": "manual",
                    "event": event,
                    "at": (now - timedelta(minutes=minutes)).isoformat().replace("+00:00", "Z"),
                    "clientId": str(uuid4()),
                    "deviceId": "bus",
                },
                201,
            )

        scan("boarded", 4)
        summary = client.get(API + path + "clearance").json()
        assert not summary["cleared"] and len(summary["remaining"]) == 1
        post(client, target, inspect(1), 409)
        scan("alighted", 2)
        post(client, target, inspect(1), 409)
        assert post(client, target, inspect(2), 200)["cleared"]
    finally:
        with transport_db.begin() as conn:
            conn.execute(text("DELETE FROM bus_inspections WHERE trip_id='trip-ten-nb'"))
