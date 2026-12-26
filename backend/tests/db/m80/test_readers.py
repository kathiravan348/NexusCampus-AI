"""Only a dedicated device with an effective mapping can send a named scan."""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from tests.db.stage7 import read, send
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m74 import without
from tests.db.stage7.test_m80_gateway import ago, event, rows, say
from tests.db.stage7.test_m80_gateway import limiter as limiter
from tests.db.stage7.test_m80_gateway import put_up as put_up
from tests.db.stage7.test_m80_gateway import world as world

from nexus.devtools.device import signed
from nexus.modules.m80.messages import PATH


@pytest.fixture
def clean(stage7_db: Engine) -> Iterator[None]:
    yield
    with stage7_db.begin() as conn:
        for t in ("attendance_reader_scans", "attendance_reader_links", "door_retention_rules"):
            conn.execute(text(f"ALTER TABLE {t} DISABLE TRIGGER {t}_append_only"))
            conn.execute(text(f"DELETE FROM {t}"))  # noqa: S608
            conn.execute(text(f"ALTER TABLE {t} ENABLE TRIGGER {t}_append_only"))


def test_dedicated(client: TestClient, put_up: Any, stage7_db: Engine, limiter: Any, clean: None) -> None:
    device, folder = put_up("access_reader")
    door, gate = put_up("access_reader")
    assert say(client, gate, events=[event()]) == []
    root = "attendance-reader-"
    people = read(client, root + "people")
    profile = people[0]["profileId"]
    today = datetime.now(UTC).date()
    body = {
        "profileId": profile,
        "deviceId": device,
        "machineCode": "example",
        "startsOn": str(today - timedelta(days=1)),
        "endsOn": str(today + timedelta(days=1)),
    }
    path = root + "links"
    with without(stage7_db, "m80.reader.supervise"):
        send(client, "POST", path, body, 403)
        read(client, root + "scans", 403)
    send(client, "POST", path, {**body, "deviceId": door}, 409)
    send(client, "POST", path, {**body, "profileId": "elsewhere"}, 404)
    result = send(client, "POST", path, body, 201)
    assert result["name"] == people[0]["name"] and "machineCode" not in result
    send(client, "POST", path, body, 409)
    say(client, folder, 409, events=[event()])
    scan = {"reference": "sample-ref", "direction": "in", "result": "matched", "machineCode": "example", "at": ago(0)}
    for _ in range(2):
        assert say(client, folder, adapter="attendance", records=[scan]) == []
    for change in ({"machineCode": "missing"}, {"direction": "out"}, {"result": "rejected"}, {"at": ago(60 * 24 * 5)}):
        assert say(client, folder, adapter="attendance", records=[{**scan, **change}])[0]["kind"] == "attendance"
    say(client, folder, 422, adapter="attendance", records=[{**scan, "template": "forbidden"}])
    say(client, gate, 422, adapter="attendance", records=[scan])
    scans = read(client, root + "scans")
    assert len(scans) == 1 and scans[0]["name"] == result["name"]
    assert len(rows(stage7_db, "iot_access_events")) == 1
    assert len(rows(stage7_db, "attendance_reader_scans")) == 1


def test_expiry(client: TestClient, put_up: Any, stage7_db: Engine, limiter: Any, clean: None) -> None:
    _, gate = put_up("access_reader")
    path = "door-retention"
    send(client, "POST", path, {"eventId": "other-tenant", "days": 1}, 404)
    send(client, "POST", path, {"eventId": None, "days": 0}, 422)
    send(client, "POST", path, {"eventId": None, "days": 3}, 200)
    assert say(client, gate, events=[event(occurredAt=ago(2880)), event(occurredAt=ago(5760))]) == []
    visible = read(client, "iot-access-events")
    assert len(visible) == 1
    send(client, "POST", path, {"eventId": visible[0]["id"], "days": 1}, 200)
    assert read(client, "iot-access-events") == []
    assert len(rows(stage7_db, "iot_access_events")) == 2


@pytest.mark.parametrize("withdraw", [True, False])
def test_same_second_replacement(
    client: TestClient, put_up: Any, monkeypatch: pytest.MonkeyPatch, withdraw: bool
) -> None:
    device, folder = put_up()
    instant = datetime.now(UTC).replace(microsecond=0)
    before = signed(folder, {"sentAt": instant.isoformat().replace("+00:00", "Z")})
    monkeypatch.setattr("nexus.modules.m80.write_router.now", lambda: instant)
    path = f"iot-devices/{device}/certificate"
    if withdraw:
        send(client, "POST", path + "/withdraw", None, 200)
    send(client, "POST", path, None, 201)
    assert client.post(PATH, json={"message": before}).status_code == (403 if withdraw else 200)
