"""A current assignment and source selection are both required to send phone points."""

import json
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.modules.m80.certificates import self_signed
from tests.db.stage7 import TENANT, insert, read, send, staff_of
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m74 import without
from tests.db.stage7.test_m80_gateway import BUS, TRIP, ago, say
from tests.db.stage7.test_m80_gateway import limiter as limiter
from tests.db.stage7.test_m80_gateway import world as world


@pytest.fixture
def source_db(stage7_db: Engine, world: None) -> Iterator[Engine]:
    yield stage7_db
    with stage7_db.begin() as c:
        c.execute(text("ALTER TABLE vehicle_source_rules DISABLE TRIGGER USER"))
        c.execute(text("DELETE FROM vehicle_source_rules WHERE vehicle_id=:v"), {"v": BUS})
        c.execute(text("ALTER TABLE vehicle_source_rules ENABLE TRIGGER USER"))


def test_sources(client: TestClient, source_db: Engine, tmp_path: Path) -> None:
    path = "position-sources"
    cfg = {"vehicleId": BUS, "main": "tracker", "backup": "driver", "silence": 30, "days": 8}
    send(client, "POST", path, {**cfg, "backup": "tracker"}, 409)
    with without(source_db, "m52.transport.manage"):
        send(client, "POST", path, cfg, 403)
    result = send(client, "POST", path, cfg, 200)
    assert result["main"] == "tracker" and result["days"] == 8
    place = {"latitude": 10.0, "longitude": 76.0}
    sample = {"tripId": TRIP, "vehicleId": BUS, "source": "driver", **place}
    phone = "position-phones"
    send(client, "POST", phone, {**sample, "at": ago(0)}, 404)
    with source_db.begin() as c:
        zone = c.scalar(
            text("""SELECT i.time_zone FROM institutions i JOIN campuses c ON c.institution_id=i.id
            WHERE c.id='cmp-rv-north'""")
        )
        c.execute(text("ALTER TABLE transport_trips DISABLE TRIGGER USER"))
        c.execute(
            text("UPDATE transport_trips SET driver_staff_profile_id=:s,date=:day WHERE id=:id"),
            {"s": staff_of(c), "day": datetime.now(ZoneInfo(zone)).date(), "id": TRIP},
        )
        c.execute(text("ALTER TABLE transport_trips ENABLE TRIGGER USER"))
    assert read(client, phone)[0]["available"]
    send(client, "POST", phone, {**sample, "at": ago(1)}, 409)
    send(client, "POST", phone, {**sample, "at": ago(0), "tripId": "trp-old"}, 404)
    point = {**sample, "at": ago(0)}
    assert send(client, "POST", phone, point, 200)["accepted"]
    assert send(client, "POST", phone, point, 200)["accepted"]
    assert client.get("/api/v1/position-sources/" + BUS).json()["active"] == "driver"
    ahead = send(client, "POST", phone, {**sample, "at": ago(-0.2)}, 200)  # a phone clock may run a little fast
    assert ahead["accepted"] and datetime.fromisoformat(ahead["at"]) <= datetime.now(UTC)
    certs = "position-certificates"
    registration = {"vehicleId": BUS, "source": "tracker"}
    send(client, "POST", certs, {**registration, "certificate": "invalid"}, 422)
    key, cert, fingerprint = self_signed(BUS, datetime.now(UTC) - timedelta(minutes=1))
    registered = send(client, "POST", certs, {**registration, "certificate": cert}, 200)
    assert registered["registered"] == ["tracker"]
    (tmp_path / "device.key").write_text(key, encoding="ascii")
    (tmp_path / "device.json").write_text(json.dumps({"fingerprint": fingerprint}), encoding="ascii")
    assert say(client, tmp_path, positions=[{**place, "at": ago(0)}]) == []
    assert not read(client, phone)[0]["available"]
    send(client, "POST", phone, {**sample, "at": ago(0)}, 404)
    assert len(read(client, f"transport-trips/{TRIP}/positions")) == 3
    send(client, "POST", certs, {**registration, "certificate": None}, 200)
    say(client, tmp_path, 403)
    with source_db.begin() as c:
        assert (
            c.scalar(
                text("SELECT count(*) FROM vehicle_positions WHERE expires_at IS NOT NULL AND vehicle_id=:v"),
                {"v": BUS},
            )
            == 3
        )


def test_expired_certificate_is_replaced(client: TestClient, source_db: Engine) -> None:
    certs = "position-certificates"
    data = {"vehicleId": BUS, "source": "gps"}
    now = datetime.now(UTC)
    send(client, "POST", certs, {**data, "certificate": self_signed(BUS, now - timedelta(minutes=1))[1]}, 200)
    fresh = {**data, "certificate": self_signed(BUS, now - timedelta(minutes=1))[1]}
    send(client, "POST", certs, fresh, 409)
    with source_db.begin() as c:
        c.execute(
            text("""UPDATE vehicle_trackers SET issued_at=now()-interval '2 days', expires_at=now()-interval '1 day'
            WHERE vehicle_id=:v AND source='gps' AND revoked_at IS NULL"""),
            {"v": BUS},
        )
    assert client.get("/api/v1/position-sources/" + BUS).json()["registered"] == []
    assert send(client, "POST", certs, fresh, 200)["registered"] == ["gps"]


def test_individual_expiry(client: TestClient, source_db: Engine) -> None:
    at = datetime.now(UTC).replace(microsecond=0) - timedelta(days=2)
    with source_db.begin() as c:
        for offset in [0, 1]:
            insert(
                c,
                "vehicle_positions",
                tenant_id=TENANT,
                trip_id=TRIP,
                vehicle_id=BUS,
                at=at + timedelta(seconds=offset),
                latitude=10,
                longitude=20,
            )
    data = {"vehicleId": BUS, "tripId": TRIP, "at": at.isoformat().replace("+00:00", "Z"), "days": 1}
    send(client, "POST", "position-expiry", data, 200)
    assert len(read(client, f"transport-trips/{TRIP}/positions")) == 1
    send(client, "POST", "position-expiry", data, 404)
