"""M80 device gateway (D303): the signature is the sign-in, and a place is known only for a bus on a trip."""

import asyncio
import json
from collections.abc import Coroutine, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.devtools.device import add_tracker, end_tracker, export, signed
from nexus.modules.m12.ratelimit import Limited, Window
from nexus.modules.m80.messages import PATH, sign
from tests.db.conftest import DbUrls
from tests.db.stage7 import OTHER, TENANT, audited, insert, owner, send
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m79 import node
from tests.db.stage7.test_m80 import SENSOR
from tests.fake_keycloak import FakeKeycloak

BUS, ROUTE, TRIP, CARD = "veh-gw", "rte-gw", "trp-gw", "crd-gw"


class Counting:
    def __init__(self) -> None:
        self.seen: list[str] = []
        self.full = False

    async def hit(self, windows: tuple[Window, ...], ip: str, form_id: str) -> None:
        self.seen.append(ip)
        if self.full:
            raise Limited(30)


def run[T](work: Coroutine[Any, Any, T]) -> T:
    return asyncio.run(work, loop_factory=asyncio.SelectorEventLoop)


def ago(minutes: float) -> str:
    return (datetime.now(UTC) - timedelta(minutes=minutes)).isoformat(timespec="milliseconds").replace("+00:00", "Z")


@pytest.fixture
def limiter(client: TestClient) -> Iterator[Counting]:
    app: Any = client.app
    app.state.client_limiter = Counting()
    yield app.state.client_limiter
    del app.state.client_limiter


def event(**more: object) -> dict[str, object]:
    return {"clientId": str(uuid4()), "direction": "in", "subjectKind": "visitor", "credential": "qr",
            "outcome": "granted", "occurredAt": ago(1), **more}  # fmt: skip


def say(client: TestClient, folder: Path, expected: int = 200, **content: object) -> Any:
    answer = client.post(PATH, json={"message": signed(folder, dict(content))})
    assert answer.status_code == expected, answer.text
    return answer.json()["refused"] if expected == 200 else answer.json()["error"]


def rows(engine: Engine, table: str) -> list[Any]:
    with engine.connect() as conn:
        return list(conn.execute(text(f"SELECT * FROM {table} WHERE tenant_id = '{TENANT}'")).mappings())  # noqa: S608


@pytest.fixture
def world(client: TestClient, kc: FakeKeycloak, stage7_db: Engine, limiter: Counting) -> Iterator[None]:
    """A bus on a trip that began 30 minutes ago, one that ended, and a card of a member of staff."""
    owner(client, kc)
    node(stage7_db, "edg-1")
    start = datetime.now(UTC) - timedelta(minutes=30)
    with stage7_db.begin() as conn:
        insert(conn, "transport_routes", id=ROUTE, tenant_id=TENANT, campus_id="cmp-rv-north", code="GW", name="GW",
               direction="to_campus", active=True)  # fmt: skip
        insert(conn, "vehicles", id=BUS, tenant_id=TENANT, plate="GW 1", seats=30, kind="bus", active=True)
        for row_id, status, began, ended in (
            (TRIP, "running", start, None),
            ("trp-old", "completed", start - timedelta(hours=9), start - timedelta(hours=8)),
        ):
            insert(conn, "transport_trips", id=row_id, tenant_id=TENANT, route_id=ROUTE, vehicle_id=BUS,
                   date=start.date(), status=status, started_at=began, ended_at=ended)  # fmt: skip
        profile = conn.scalar(text(f"SELECT id FROM role_profiles WHERE tenant_id = '{TENANT}' AND kind = 'staff'"))  # noqa: S608
        insert(conn, "campus_cards", id=CARD, tenant_id=TENANT, holder_kind="staff", holder_ref_id=profile,
               card_number_last4="1234", form="physical", status="active", issued_on=start.date(), created_at=start,
               updated_at=start)  # fmt: skip
    yield
    with stage7_db.begin() as conn:
        for table in ("vehicle_positions", "transport_trips", "vehicle_trackers"):
            conn.execute(text(f"DELETE FROM {table} WHERE vehicle_id = '{BUS}'"))  # noqa: S608
        for table, row_id in (("vehicles", BUS), ("transport_routes", ROUTE), ("campus_cards", CARD)):
            conn.execute(text(f"DELETE FROM {table} WHERE id = '{row_id}'"))  # noqa: S608


@pytest.fixture
def put_up(client: TestClient, world: None, test_db: DbUrls, tmp_path: Path) -> Any:
    """Adds a device in the app, makes its certificate and puts the key into a folder."""
    app: Any = client.app

    def make(kind: str = "environment_sensor", utility: str | None = None) -> tuple[str, Path]:
        body = {**SENSOR, "kind": kind, "utility": utility, "externalId": str(uuid4()),
                "edgeNodeId": "edg-1" if kind == "access_reader" else None}  # fmt: skip
        made = send(client, "POST", "iot-devices", body, 201)["id"]
        send(client, "POST", f"iot-devices/{made}/certificate", None, 201)
        folder = tmp_path / str(uuid4())
        run(export(test_db.owner_url, app.state.vault, made, folder))
        return made, folder

    return make


def test_the_key_leaves_once(
    client: TestClient, put_up: Any, stage7_db: Engine, test_db: DbUrls, tmp_path: Path
) -> None:
    device, folder = put_up()
    app: Any = client.app
    assert rows(stage7_db, "iot_device_identities")[0]["private_key"] is None
    with stage7_db.connect() as conn:
        assert audited(conn, device) == ["certificate"]
    with pytest.raises(ValueError, match="already handed out"):
        run(export(test_db.owner_url, app.state.vault, device, tmp_path / "again"))
    assert say(client, folder, readings=[{"metric": "co2_ppm", "value": 500, "recordedAt": ago(1)}]) == []


def test_figures(client: TestClient, put_up: Any, stage7_db: Engine) -> None:
    _, sensor = put_up()
    good = {"metric": "temperature_c", "value": -3.5, "recordedAt": ago(2)}
    left_out = say(client, sensor, readings=[
        good, good, {**good, "metric": "energy_kwh"},
        {"metric": "humidity_percent", "value": 101, "recordedAt": ago(2)},
        {**good, "recordedAt": ago(-10)}, {**good, "recordedAt": ago(60 * 24 * 40)},
    ])  # fmt: skip
    assert [(row["index"], row["reason"]) for row in left_out] == [
        (2, "metric"),
        (3, "value"),
        (4, "time"),
        (5, "time"),
    ]
    assert [row["value"] for row in rows(stage7_db, "iot_readings")] == [-3.5]
    meter, folder = put_up("energy_meter", "water")
    newest, older = ago(1), ago(50)
    for at in (newest, older):
        assert say(client, folder, readings=[{"metric": "water_litres", "value": 12, "recordedAt": at}]) == []
    (row,) = rows(stage7_db, "iot_energy_meters")
    assert row["device_id"] == meter and row["last_reading_at"] == datetime.fromisoformat(newest)


def test_door_events_follow_the_gate_rules(client: TestClient, put_up: Any, stage7_db: Engine) -> None:
    device, reader = put_up("access_reader")
    by_card = event(subjectKind="staff", credential="card", cardId=CARD, offline=True)
    assert say(client, reader, events=[by_card]) == [] and say(client, reader, events=[by_card]) == []
    (row,) = rows(stage7_db, "iot_access_events")
    assert row["device_id"] == device and row["recorded_offline"] and row["synced_at"] >= row["occurred_at"]
    with stage7_db.connect() as conn:
        assert row["subject_id"] == conn.scalar(text(f"SELECT holder_ref_id FROM campus_cards WHERE id = '{CARD}'"))  # noqa: S608
    unknown = event(subjectKind="staff", credential="card", cardId="crd-none")
    left_out = say(client, reader, events=[
        {**by_card, "direction": "out"},  # the same number for something else
        unknown,
        {**unknown, "outcome": "denied", "deniedReason": "unknown_card"},
        event(subjectKind="learner", credential="biometric_match"),
        event(subjectKind="learner", credential="biometric_match", subjectId="nobody"),
        {**by_card, "clientId": str(uuid4()), "subjectKind": "learner"},
        event(occurredAt=ago(-6)),
        event(),
        event(subjectKind="vehicle", credential="pin", subjectId=BUS),
    ])  # fmt: skip
    expected = [(0, "clientId"), (1, "card"), (3, "subject"), (4, "subject"), (5, "subject"), (6, "time")]
    assert [(row["index"], row["reason"]) for row in left_out] == expected
    assert len(rows(stage7_db, "iot_access_events")) == 4
    _, sensor = put_up()
    assert say(client, sensor, events=[event()])[0]["reason"] == "kind"


def test_no_place_for_a_template(client: TestClient, put_up: Any, stage7_db: Engine) -> None:
    _, reader = put_up("access_reader")
    for extra in ("template", "image", "score", "personName"):
        say(client, reader, 422, events=[event(credential="biometric_match", **{extra: "x"})])
        say(client, reader, 422, **{extra: "x"})
    say(client, reader, 422, events=[event(outcome="denied")])
    say(client, reader, 409, positions=[{"latitude": 1, "longitude": 1, "at": ago(1)}])
    assert rows(stage7_db, "iot_access_events") == []


def test_only_the_signature_opens(client: TestClient, put_up: Any, limiter: Counting) -> None:
    _, folder = put_up()
    fingerprint = json.loads((folder / "device.json").read_text())["fingerprint"]
    stranger = ec.generate_private_key(ec.SECP256R1())
    token = signed(folder, {})
    head, body, tail = token.split(".")
    for wrong in (
        sign(stranger, fingerprint, {"sentAt": ago(0)}),
        sign(stranger, "0" * 64, {"sentAt": ago(0)}),
        f"{head}.{body[:-4]}AAAA.{tail}",
        f"{head}.{body}.",
        "x" * 40,
    ):
        assert client.post(PATH, json={"message": wrong}).status_code == 401
    assert limiter.seen == []
    assert client.post(PATH, json={"message": token}).status_code == 200
    limiter.full = True
    assert client.post(PATH, json={"message": token}).headers["retry-after"] == "30"


def test_a_certificate_ends(client: TestClient, put_up: Any, stage7_db: Engine) -> None:
    device, folder = put_up()
    waited = signed(folder, {"readings": [{"metric": "co2_ppm", "value": 1, "recordedAt": ago(5)}]})
    path = f"iot-devices/{device}/certificate"
    with stage7_db.begin() as conn:  # an hour old, so that the new one starts later
        conn.execute(text("UPDATE iot_device_identities SET issued_at = issued_at - interval '1 hour'"))
    asyncio.run(asyncio.sleep(1.1))
    send(client, "POST", path, None, 201)
    assert client.post(PATH, json={"message": waited}).status_code == 200  # sent before, arrived late
    asyncio.run(asyncio.sleep(1.1))
    say(client, folder, 403)  # sent with the old key after it was replaced
    send(client, "POST", f"{path}/withdraw", None, 200)
    with stage7_db.begin() as conn:
        conn.execute(text("UPDATE iot_device_identities SET revoked_at = now() - interval '8 days', "
                          "issued_at = now() - interval '9 days' WHERE certificate = (SELECT certificate FROM "
                          "iot_device_identities ORDER BY issued_at LIMIT 1)"))  # fmt: skip
    assert client.post(PATH, json={"message": waited}).status_code == 403


def test_a_stolen_device_is_cut_off(client: TestClient, put_up: Any, test_db: DbUrls, tmp_path: Path) -> None:
    device, folder = put_up()
    app: Any = client.app
    before = signed(folder, {})
    send(client, "POST", f"iot-devices/{device}/certificate/withdraw", None, 200)
    assert client.post(PATH, json={"message": before}).status_code == 403
    send(client, "POST", f"iot-devices/{device}/certificate", None, 201)
    assert client.post(PATH, json={"message": before}).status_code == 403  # a new key does not bring the old one back
    run(export(test_db.owner_url, app.state.vault, device, tmp_path / "new"))
    say(client, tmp_path / "new", state="faulty")
    (row,) = [row for row in client.get("/api/v1/iot-devices").json()["items"] if row["id"] == device]
    assert row["status"] == "faulty"
    say(client, tmp_path / "new", state="ok")
    send(client, "POST", f"iot-devices/{device}/retire", None, 200)
    say(client, tmp_path / "new", 403)


def test_a_bus_only_while_it_is_on_a_trip(
    client: TestClient, world: None, stage7_db: Engine, test_db: DbUrls, tmp_path: Path
) -> None:
    folder = tmp_path / "bus"
    run(add_tracker(test_db.owner_url, BUS, folder))
    place = {"latitude": 9.93, "longitude": 76.26, "speedKph": 31.5}
    now_there, at_home, last_night = {**place, "at": ago(1)}, {**place, "at": ago(200)}, {**place, "at": ago(60 * 9)}
    left_out = say(client, folder, positions=[now_there, now_there, at_home, last_night])
    assert [(row["index"], row["reason"]) for row in left_out] == [(2, "trip")]
    kept = rows(stage7_db, "vehicle_positions")
    assert {row["trip_id"] for row in kept if row["vehicle_id"] == BUS} == {TRIP, "trp-old"}
    assert client.get(f"/api/v1/transport-trips/{TRIP}/positions").json()["total"] == 1
    say(client, folder, 409, readings=[{"metric": "co2_ppm", "value": 1, "recordedAt": ago(1)}])
    run(end_tracker(test_db.owner_url, BUS))
    say(client, folder, 403)
    with pytest.raises(ValueError, match="no tracker"):
        run(end_tracker(test_db.owner_url, BUS))
    with pytest.raises(ValueError, match="not known"):
        run(add_tracker(test_db.owner_url, OTHER, tmp_path / "x"))


def test_no_key_is_written_over(world: None, test_db: DbUrls, tmp_path: Path) -> None:
    run(add_tracker(test_db.owner_url, BUS, tmp_path))
    with pytest.raises(FileExistsError):
        run(add_tracker(test_db.owner_url, BUS, tmp_path))
