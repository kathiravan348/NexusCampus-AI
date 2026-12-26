"""A duty is serialized and only the holder may record an exception."""

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from tests.db.m80.test_readers import clean as clean
from tests.db.stage7 import read, send, staff_of
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m74 import without
from tests.db.stage7.test_m80_gateway import limiter as limiter
from tests.db.stage7.test_m80_gateway import put_up as put_up
from tests.db.stage7.test_m80_gateway import world as world


@pytest.fixture
def duties(stage7_db: Engine, clean: None) -> Iterator[None]:
    yield
    with stage7_db.begin() as c:
        c.execute(text("ALTER TABLE reader_duties DISABLE TRIGGER USER"))
        c.execute(text("DELETE FROM reader_duties"))
        c.execute(text("ALTER TABLE reader_duties ENABLE TRIGGER USER"))
        c.execute(text("DELETE FROM role_profiles WHERE id='reader-backup-test'"))


def test_reader_duty(
    client: TestClient, stage7_db: Engine, put_up: Any, duties: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    device, folder = put_up("access_reader")
    path = "reader-duties"
    assert not read(client, path)
    with stage7_db.begin() as c:
        me = staff_of(c)
    day = datetime.now(UTC).date() - timedelta(days=1)
    link = send(
        client,
        "POST",
        "attendance-reader-links",
        {
            "profileId": me,
            "deviceId": device,
            "machineCode": "demo",
            "startsOn": str(day),
            "endsOn": str(day + timedelta(days=3)),
        },
        201,
    )
    (r,) = read(client, path)
    assert r["manage"] and not r["mine"]
    assert me in {p["id"] for p in r["candidates"]}
    body = {"version": 0, "action": "assign", "targetId": me, "deviceId": device}
    send(client, "POST", path, {**body, "backups": ["elsewhere"]}, 409)
    with without(stage7_db, "m80.reader.supervise"):
        read(client, path, 403)
        send(client, "POST", path, body, 403)

    def claim(_: int) -> int:
        return client.post("/api/v1/" + path, json=body, headers={"Idempotency-Key": str(uuid4())}).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(claim, range(2))) == [200, 409]
    (duty,) = read(client, path)
    assert duty["mine"] and not duty["canTake"]
    change = {"version": 1, "deviceId": device}
    send(client, "POST", path, {**change, "action": "takeover"}, 403)
    send(client, "POST", path, {**change, "action": "handover", "targetId": "elsewhere"}, 403)
    check = {**change, "action": "missed", "linkId": link["id"], "day": str(day)}
    send(client, "POST", path, {**check, "action": "wrong"}, 409)
    send(client, "POST", path, check, 200)
    assert read(client, path)[0]["recent"][0]["action"] == "missed"
    with stage7_db.begin() as c:
        notice = c.scalar(
            text("SELECT payload FROM domain_events_outbox WHERE event_id=:id"), {"id": duty["recent"][0]["id"]}
        )
        assert set(notice) == {"recipientPersonIds", "channels"} and len(notice["recipientPersonIds"]) == 1
        assert c.scalar(text("SELECT count(*) FROM attendance_reader_scans")) == 0

    # Give a second active staff candidate the supervisor's scope for the transfer scenario.
    from nexus.modules.m80 import reader_duties

    with stage7_db.begin() as c:
        c.execute(
            text("""
            INSERT INTO role_profiles(id,tenant_id,person_id,institution_id,campus_id,kind,effective_from,status)
            SELECT 'reader-backup-test',p.tenant_id,u.person_id,p.institution_id,p.campus_id,'staff',
                current_date-2,'active' FROM role_profiles p JOIN users u ON u.tenant_id=p.tenant_id
            WHERE p.id=:id AND p.person_id<>u.person_id AND u.status='active' LIMIT 1
        """),
            {"id": me},
        )
        uid = c.scalar(
            text("SELECT u.id FROM users u JOIN role_profiles p ON p.person_id=u.person_id WHERE p.id=:id"), {"id": me}
        )
    from nexus.core.permissions import load_grants as original

    async def supervisor(db: Any, user_id: str, today: Any) -> Any:
        return await original(db, uid, today)

    monkeypatch.setattr(reader_duties, "load_grants", supervisor)
    other = next(p["id"] for p in read(client, path)[0]["candidates"] if p["id"] != me)
    send(client, "POST", path, {**body, "version": 2, "backups": [other]}, 200)
    handed = send(client, "POST", path, {**change, "version": 3, "action": "handover", "targetId": other}, 200)
    assert read(client, path)[0]["canTake"]
    send(client, "POST", path, {**check, "version": 4}, 403)
    send(client, "POST", path, {**change, "version": 4, "action": "takeover"}, 200)
    assert read(client, path)[0]["mine"]
    from tests.db.stage7.test_m80_gateway import ago, say

    scan = {"reference": "sample-tap", "direction": "in", "result": "matched", "machineCode": "demo", "at": ago(0)}
    assert say(client, folder, adapter="attendance", records=[scan]) == []
    assert len(read(client, path)[0]["scans"]) == 1
    with stage7_db.begin() as c:
        payload = c.scalar(text("SELECT payload FROM domain_events_outbox WHERE event_id=:id"), {"id": handed["id"]})
        assert len(payload["recipientPersonIds"]) == 2
