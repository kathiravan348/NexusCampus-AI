"""Adapter samples use the same strict conversion as signed live batches."""

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from tests.db.conftest import DbUrls
from tests.db.stage7 import owner, send
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m74 import without
from tests.db.stage7.test_m80_gateway import BUS, ago, rows, run, say
from tests.db.stage7.test_m80_gateway import limiter as limiter
from tests.db.stage7.test_m80_gateway import put_up as put_up
from tests.db.stage7.test_m80_gateway import world as world
from tests.fake_keycloak import FakeKeycloak

from nexus.devtools.device import add_tracker
from nexus.modules.m80.adapters import Attendance


def test_simulation(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    path = "iot-simulations"
    tables = ["iot_access_events", "vehicle_positions", "attendance_marks"]
    before = [rows(stage7_db, t) for t in tables]
    for kind in ("gate", "tracker", "attendance"):
        for scenario in ("normal", "duplicate", "invalid"):
            report = send(client, "POST", path, {"adapter": kind, "scenario": scenario}, 200)
            assert report == {
                "adapter": kind,
                "accepted": 3 if scenario == "normal" else 2,
                "rejected": int(scenario == "invalid"),
                "duplicates": int(scenario == "duplicate"),
            }
    assert before == [rows(stage7_db, t) for t in tables]
    send(client, "POST", path, {"adapter": "gate", "scenario": "normal", "subjectId": "hidden"}, 422)
    with without(stage7_db, "m80.devices.manage"):
        send(client, "POST", path, {"adapter": "gate", "scenario": "normal"}, 403)


def test_gate_adapter(client: TestClient, put_up: Any, stage7_db: Engine, limiter: Any) -> None:
    _, gate = put_up("access_reader")
    row = {"reference": "door-0001", "at": ago(1), "direction": "in", "credential": "qr", "result": "granted"}
    assert say(client, gate, adapter="gate", records=[row, row]) == []
    events = rows(stage7_db, "iot_access_events")
    assert len(events) == 1 and events[0]["subject_id"] is None
    for extra in ("subjectId", "cardId", "score", "template"):
        say(client, gate, 422, adapter="gate", records=[{**row, extra: "hidden"}])
    say(client, gate, 422, adapter="gate", records=[row] * 101)
    say(client, gate, 422, adapter="gate", events=[], records=[row])
    attendance = {
        "reference": "scan-0001",
        "machineCode": "sample",
        "at": ago(1),
        "result": "matched",
        "direction": "in",
    }
    say(client, gate, 422, adapter="attendance", records=[attendance])
    with pytest.raises(ValueError):
        Attendance.model_validate({**attendance, "photo": "hidden"})


def test_position_adapter(client: TestClient, world: None, test_db: DbUrls, tmp_path: Path, limiter: Any) -> None:
    run(add_tracker(test_db.owner_url, BUS, tmp_path))
    point = {"lat": 9.93, "lon": 76.26, "at": ago(1), "kph": 5}
    assert say(client, tmp_path, adapter="tracker", records=[point]) == []
    assert say(client, tmp_path, adapter="tracker", records=[{**point, "at": ago(200)}])[0]["reason"] == "trip"
    say(client, tmp_path, 422, adapter="tracker", records=[{**point, "lat": 95}])
