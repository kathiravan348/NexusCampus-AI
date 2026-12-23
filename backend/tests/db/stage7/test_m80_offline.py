"""A door reader behind a campus server without internet (M79 and M80, D303)."""

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine

from nexus.devtools.device import export, signed
from nexus.modules.m80.messages import PATH
from tests.db.conftest import DbUrls
from tests.db.stage7 import read, send
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.edge_campus import Campus, run
from tests.db.stage7.edge_campus import campus as campus
from tests.db.stage7.test_m79 import node
from tests.db.stage7.test_m80 import SENSOR
from tests.db.stage7.test_m80_gateway import Counting, event, rows
from tests.db.stage7.test_m80_gateway import limiter as limiter


def reader(client: TestClient, url: str, server: str, folder: Path, serial: str) -> str:
    body = {**SENSOR, "kind": "access_reader", "edgeNodeId": server, "externalId": serial}
    made: str = send(client, "POST", "iot-devices", body, 201)["id"]
    send(client, "POST", f"iot-devices/{made}/certificate", None, 201)
    app: Any = client.app
    run(export(url, app.state.vault, made, folder))
    return made


@pytest.fixture
def doors(campus: Campus, client: TestClient, test_db: DbUrls, stage7_db: Engine, tmp_path: Path) -> tuple[Path, Path]:
    """A reader of this server and one of another server."""
    (own,) = read(client, "edge-nodes")
    node(stage7_db, "edg-far-gate")
    mine, other = tmp_path / "mine", tmp_path / "other"
    reader(client, test_db.owner_url, own["id"], mine, "SN-mine")
    reader(client, test_db.owner_url, "edg-far-gate", other, "SN-other")
    assert run(campus.link.once()) is True  # it learns its readers
    return mine, other


def say(campus: Campus, folder: Path, expected: int, **content: object) -> Any:
    answer = campus.device.post(PATH, json={"message": signed(folder, dict(content))})
    assert answer.status_code == expected, answer.text
    return answer


def test_doors_work_without_internet(
    campus: Campus, doors: tuple[Path, Path], stage7_db: Engine, limiter: Counting
) -> None:
    mine, other = doors
    say(campus, mine, 200, events=[event()])
    campus.cut()
    late = event(offline=True)
    message = {"message": signed(mine, {"events": [late]})}
    for _ in range(2):
        held = campus.device.post(PATH, json=message)
        assert held.status_code == 202 and held.headers["x-nexus-edge"] == "held"
    assert campus.store.count()[0] == 1 and len(rows(stage7_db, "iot_access_events")) == 1
    say(campus, other, 503, events=[event()])  # not a reader of this server
    assert campus.device.post(PATH, json={"message": "x" * 40}).status_code == 503
    say(campus, mine, 422, events=[event(template="x")])
    raw = b"".join(path.read_bytes() for path in (campus.folder / "data").iterdir())
    assert message["message"].encode() not in raw and str(late["clientId"]).encode() not in raw

    campus.back()
    limiter.full = True
    assert run(campus.link.once()) is False and campus.store.count()[0] == 1  # busy: it waits
    limiter.full = False
    assert run(campus.link.once()) is True and campus.store.count()[0] == 0
    assert {row["client_id"] for row in rows(stage7_db, "iot_access_events")} >= {late["clientId"]}


def test_a_withdrawn_reader_does_not_block_the_line(
    campus: Campus, doors: tuple[Path, Path], client: TestClient, stage7_db: Engine, limiter: Counting
) -> None:
    mine, _ = doors
    campus.cut()
    say(campus, mine, 202, events=[event()])
    (device,) = [row for row in read(client, "iot-devices") if row["externalId"] == "SN-mine"]
    send(client, "POST", f"iot-devices/{device['id']}/certificate/withdraw", None, 200)
    campus.back()
    assert run(campus.link.once()) is True and campus.store.count()[0] == 0
    assert rows(stage7_db, "iot_access_events") == []
    assert json.loads(campus.store.fact("readers") or "") == {}
    campus.cut()
    say(campus, mine, 503, events=[event()])
