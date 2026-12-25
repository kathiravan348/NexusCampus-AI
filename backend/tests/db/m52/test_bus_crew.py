from datetime import UTC, datetime
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.m52 import manager, post, tap
from tests.db.m52 import transport_db as transport_db
from tests.db.m60 import API, TENANT_A, tenant_ids
from tests.fake_keycloak import FakeKeycloak


def test_crew(client: TestClient, kc: FakeKeycloak, transport_db: Engine) -> None:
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
        target = "bus-crew-reports"

        def check(kind: str, passed: bool) -> dict[str, object]:
            return {
                "kind": kind,
                "brakes": passed,
                "doors": True,
                "kit": True,
                "clientId": str(uuid4()),
                "tripId": "trip-ten-nb",
                "vehicleId": "vehicle-ten-nb",
                "at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
            }

        body = check("check", False)
        post(client, target, body, 404)
        duty = client.get(API + path + "duty").json()
        owner = next(c["id"] for c in duty["candidates"] if "Robert" in c["name"])
        post(client, path + "duty", {"takerId": owner, "backupId": None, "dispatchPhone": "+12025550100"}, 200)
        assert client.get(API + "bus-duties").json()["items"][0]["stops"] == ["Stop A", "Stop B"]
        defect = post(client, target, body, 200)
        assert defect["kind"] == "defect" and post(client, target, body, 200) == defect
        post(client, path + "status", tap("start"), 409)
        assert post(client, target, check("check", True), 200)["kind"] == "ready"
        post(client, path + "status", tap("start"), 200)
        sos = post(client, target, check("sos", False), 200)
        assert sos["acknowledged"] is False
        assert client.get(API + target).json()["total"] == 2
        post(client, f"{target}/{sos['id']}/acknowledge", {}, 404)
    finally:
        with transport_db.begin() as conn:
            conn.execute(text("DELETE FROM bus_crew_reports WHERE trip_id='trip-ten-nb'"))
