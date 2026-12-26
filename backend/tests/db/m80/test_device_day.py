"""One school morning with signed simulated devices, from the first tap to the end of the bus trip (NEX-848)."""

import json
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from tests.db.m52 import tap
from tests.db.m52.test_position_sources import source_db as source_db
from tests.db.m80.test_reader_duties import duties as duties
from tests.db.m80.test_readers import clean as clean
from tests.db.stage7 import TENANT, insert, read, send, staff_of
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m80_gateway import BUS, ROUTE, TRIP, ago, say
from tests.db.stage7.test_m80_gateway import limiter as limiter
from tests.db.stage7.test_m80_gateway import put_up as put_up
from tests.db.stage7.test_m80_gateway import world as world

from nexus.devtools.device import signed
from nexus.modules.m80.certificates import self_signed
from nexus.modules.m80.messages import PATH


def test_a_reader_from_the_box_to_its_withdrawal(
    client: TestClient, put_up: Any, stage7_db: Engine, duties: None
) -> None:
    device, folder = put_up("access_reader")
    with stage7_db.begin() as conn:
        me = staff_of(conn)
    today = datetime.now(UTC).date()
    link = {"deviceId": device, "profileId": me, "machineCode": "0007"}
    span = {"startsOn": str(today - timedelta(days=1)), "endsOn": str(today + timedelta(days=30))}
    send(client, "POST", "attendance-reader-links", {**link, **span}, 201)
    duty = {"deviceId": device, "version": 0, "action": "assign", "targetId": me}
    send(client, "POST", "reader-duties", duty, 200)

    def scan(reference: str, minutes: float, direction: str = "in") -> dict[str, object]:
        return {"reference": reference, "at": ago(minutes), "machineCode": "0007", "direction": direction,
                "result": "matched"}  # fmt: skip

    # A tap from before the person was linked is never credited to them.
    assert len(say(client, folder, adapter="attendance", records=[scan("tap-before", 5)])) == 1
    with stage7_db.begin() as conn:  # from here on the person was linked the day before
        conn.execute(text("ALTER TABLE attendance_reader_links DISABLE TRIGGER attendance_reader_links_append_only"))
        conn.execute(text("UPDATE attendance_reader_links SET created_at=created_at-interval '1 day'"))
        conn.execute(text("ALTER TABLE attendance_reader_links ENABLE TRIGGER attendance_reader_links_append_only"))

    # The reader lost its connection: the message was signed at the time and arrives after a newer one, twice.
    held = signed(folder, {"adapter": "attendance", "records": [scan("tap-early", 40)]})
    assert say(client, folder, adapter="attendance", records=[scan("tap-late", 1, "out")]) == []
    for _ in range(2):
        answer = client.post(PATH, json={"message": held})
        assert answer.status_code == 200 and answer.json()["refused"] == []
    # Somebody the reader knows but the school has not linked is not recorded.
    unknown = {**scan("tap-other", 1), "machineCode": "9999"}
    assert [row["index"] for row in say(client, folder, adapter="attendance", records=[unknown])] == [0]
    (view,) = read(client, "reader-duties")
    assert view["mine"] and sorted(row["direction"] for row in view["scans"]) == ["in", "out"]

    send(client, "POST", f"iot-devices/{device}/certificate/withdraw", None, 200)
    say(client, folder, 403, adapter="attendance", records=[scan("tap-stolen", 0)])
    assert len(read(client, "attendance-reader-scans")) == 2


@pytest.fixture
def route(source_db: Engine) -> Iterator[Engine]:
    """Three stops, the first due 15 minutes ago, on a trip that started 30 minutes ago with me as the driver."""
    with source_db.begin() as conn:
        zone = ZoneInfo(
            conn.scalar(text("SELECT i.time_zone FROM institutions i JOIN campuses c ON c.institution_id=i.id "
                             "WHERE c.id='cmp-rv-north'"))
        )  # fmt: skip
        now = datetime.now(zone)
        for order, minutes in enumerate((-15, -5, 5), 1):
            insert(conn, "transport_route_stops", tenant_id=TENANT, route_id=ROUTE, id=f"stop-{order}",
                   name=f"Stop {order}", stop_order=order, latitude=53.80 + order / 100, longitude=-1.55,
                   scheduled_time=(now + timedelta(minutes=minutes)).strftime("%H:%M"))  # fmt: skip
        conn.execute(text("ALTER TABLE transport_trips DISABLE TRIGGER USER"))
        conn.execute(
            text("UPDATE transport_trips SET driver_staff_profile_id=:me, date=:day WHERE id=:id"),
            {"me": staff_of(conn), "day": now.date(), "id": TRIP},
        )
        conn.execute(text("ALTER TABLE transport_trips ENABLE TRIGGER USER"))
    yield source_db
    with source_db.begin() as conn:
        conn.execute(text("DELETE FROM transport_route_stops WHERE route_id=:r"), {"r": ROUTE})


def test_a_tracker_from_the_box_to_the_end_of_the_trip(client: TestClient, route: Engine, tmp_path: Path) -> None:
    settings = {"vehicleId": BUS, "main": "tracker", "backup": "driver", "silence": 30, "days": 30}
    send(client, "POST", "position-sources", settings, 200)
    with route.begin() as conn:  # the choice of the source was made before this morning's trip
        conn.execute(text("ALTER TABLE vehicle_source_rules DISABLE TRIGGER USER"))
        conn.execute(text("UPDATE vehicle_source_rules SET created_at=created_at-interval '1 day'"))
        conn.execute(text("ALTER TABLE vehicle_source_rules ENABLE TRIGGER USER"))
    # The tracker makes its own key; only the public certificate is registered in the app.
    key, certificate, fingerprint = self_signed(BUS, datetime.now(UTC) - timedelta(hours=1))
    (tmp_path / "device.key").write_text(key, encoding="ascii")
    (tmp_path / "device.json").write_text(json.dumps({"fingerprint": fingerprint}), encoding="ascii")
    registration = {"vehicleId": BUS, "source": "tracker"}
    send(client, "POST", "position-certificates", {**registration, "certificate": certificate}, 200)

    def bus() -> dict[str, Any]:
        (row,) = read(client, "bus-map")
        found: dict[str, Any] = row
        return found

    def drive(*points: tuple[float, float], code: int = 200) -> list[dict[str, Any]]:
        records = [{"at": ago(minutes), "lat": latitude, "lon": -1.55, "kph": 30} for minutes, latitude in points]
        refused: list[dict[str, Any]] = say(client, tmp_path, code, adapter="tracker", records=records)
        return refused

    assert bus()["at"] is None and bus()["silent"]
    # At the first stop 12 minutes ago, about 3 minutes late, then on the way; the last point is two minutes old.
    assert drive((12, 53.81), (6, 53.815), (2, 53.817)) == []
    row = bus()
    assert [stop["passed"] for stop in row["stops"]] == [True, False, False]
    assert row["silent"] and all(stop["arrival"] is None for stop in row["stops"])

    # The driver's phone takes over while the tracker is silent.
    assert read(client, "position-phones")[0]["available"]
    phone = {"tripId": TRIP, "vehicleId": BUS, "source": "driver", "latitude": 53.82, "longitude": -1.55}
    assert send(client, "POST", "position-phones", {**phone, "at": ago(0)}, 200)["accepted"]
    row = bus()
    assert [stop["passed"] for stop in row["stops"]] == [True, True, False] and not row["silent"]
    assert row["stops"][2]["arrival"] and 4 <= row["delayMinutes"] <= 6

    # The tracker is back, so the phone stops counting; the bus reaches the last stop.
    assert drive((0, 53.83)) == []
    assert not read(client, "position-phones")[0]["available"]
    assert all(stop["passed"] for stop in bus()["stops"])
    assert client.get(f"/api/v1/position-sources/{BUS}").json()["active"] == "tracker"

    recorded = len(read(client, f"transport-trips/{TRIP}/positions"))
    send(client, "POST", f"transport-trips/{TRIP}/status", tap("end", delayMinutes=5), 200)
    assert [row["reason"] for row in drive((0, 53.84))] == ["trip"]
    assert read(client, "bus-map") == []
    assert len(read(client, f"transport-trips/{TRIP}/positions")) == recorded == 5
    send(client, "POST", "position-certificates", {**registration, "certificate": None}, 200)
    drive((0, 53.84), code=403)
