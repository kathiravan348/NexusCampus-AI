"""A campus server and the main server under test, with a line that the tests can cut (D301)."""

import asyncio
from collections.abc import Coroutine, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import uuid4

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER, SESSION_COOKIE
from nexus.edge.link import Link
from nexus.edge.proxy import make_app
from nexus.edge.run import join
from nexus.edge.store import Store, read_key
from tests.db.stage7 import API, owner, read, send, staff_of
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m79 import NAMES, TOM
from tests.fake_keycloak import FakeKeycloak

NORTH, SOUTH = "cmp-rv-north", "cmp-rv-south"


class Line(httpx2.AsyncBaseTransport):
    """The internet between the campus server and the main server under test."""

    def __init__(self, hub: TestClient) -> None:
        self.hub, self.cut, self.status, self.asked = hub, False, 0, 0

    async def handle_async_request(self, request: httpx2.Request) -> httpx2.Response:
        if self.cut:
            raise httpx2.ConnectError("no line")
        self.asked += 1
        if self.status:
            return httpx2.Response(self.status, content=b"<html>", headers={"content-type": "text/html"})
        plain = httpx2.Request(request.method, request.url, headers=request.headers, content=await request.aread())
        answer = await asyncio.to_thread(self.hub._transport.handle_request, plain)
        content = answer.read()
        return httpx2.Response(answer.status_code, headers=answer.headers.raw, content=content)


@dataclass
class Campus:
    line: Line
    link: Link
    store: Store
    device: TestClient
    folder: Path

    def cut(self) -> None:
        self.line.cut = True
        self.link._down_until = 0.0

    def back(self) -> None:
        self.line.cut = False
        self.link._down_until = 0.0


def run[T](work: Coroutine[Any, Any, T]) -> T:
    return asyncio.run(work, loop_factory=asyncio.SelectorEventLoop)


@pytest.fixture
def campus(client: TestClient, kc: FakeKeycloak, stage7_db: Engine, tmp_path: Path) -> Iterator[Campus]:
    """A server that Tom asked for and Helen let in, with Helen signed in through it."""
    owner(client, kc)
    code = send(client, "POST", "edge-nodes", NAMES, 201)["code"]
    (row,) = read(client, "edge-enrolments")
    store = Store(tmp_path / "data", read_key(tmp_path / "key"))
    line = Line(client)
    link = Link(store, httpx2.AsyncClient(transport=line, base_url="https://testserver"), tmp_path, "7.0.0")
    run(join(store, link.http, code.lower()))
    assert run(link.once()) is False  # nobody has said yes
    with stage7_db.begin() as conn:
        conn.execute(text("UPDATE edge_enrolments SET requested_by_staff_profile_id = :s"), {"s": staff_of(conn, TOM)})
    send(client, "POST", f"edge-enrolments/{row['id']}/decision", {"decision": "approve"}, 200)
    with TestClient(make_app(link, background=False), base_url="https://testserver") as device:
        sign_in_here(device, client)
        yield Campus(line, link, store, device, tmp_path)
    store.close()
    with stage7_db.begin() as conn:
        conn.execute(text("ALTER TABLE gate_log_entries DISABLE TRIGGER USER"))
        conn.execute(text("DELETE FROM gate_log_entries WHERE gate_id = 'edge-test'"))
        conn.execute(text("ALTER TABLE gate_log_entries ENABLE TRIGGER USER"))


def sign_in_here(device: TestClient, hub: TestClient) -> None:
    device.cookies.clear()
    for name in (SESSION_COOKIE, CSRF_COOKIE):
        device.cookies.set(name, hub.cookies[name], domain="testserver.local", path="/")
    device.headers[CSRF_HEADER] = hub.cookies[CSRF_COOKIE]


def entry(campus_id: str = NORTH, **more: object) -> dict[str, object]:
    at = (datetime.now(UTC) - timedelta(minutes=1)).isoformat(timespec="seconds").replace("+00:00", "Z")
    return {"campusId": campus_id, "gateId": "edge-test", "at": at, "direction": "in", "subjectKind": "vehicle",
            "subjectRefId": None, "vehiclePlate": "TN01AB1234", "method": "manual", "correctsEntryId": None,
            "clientId": str(uuid4()), "deviceId": "tablet-1", **more}  # fmt: skip


def record(campus: Campus, body: dict[str, object], expected: int = 202, key: str | None = None) -> httpx2.Response:
    headers = {"Idempotency-Key": key or str(uuid4())}
    answer = campus.device.post(API + "gate-log", json=body, headers=headers)
    assert answer.status_code == expected, answer.text
    return answer


def stored(engine: Engine, column: str = "count(*)") -> Any:
    with engine.connect() as conn:
        return conn.scalar(text(f"SELECT {column} FROM gate_log_entries WHERE gate_id = 'edge-test'"))  # noqa: S608
