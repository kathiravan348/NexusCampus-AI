"""M79 campus server (D301): what its secret opens, its joining code, its disk and its end."""

import asyncio
from collections.abc import Callable
from pathlib import Path
from typing import get_args

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine

from nexus.core.sessions import CSRF_HEADER, SESSION_COOKIE
from nexus.edge.link import Ended
from nexus.edge.run import hub_address
from nexus.edge.store import Store
from nexus.modules.m79.hub_schemas import ServedIn
from nexus.modules.m79.travel import CHANGES, READS, change_of, read_of
from tests.db.stage7 import API, owner, read, send
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.edge_campus import Campus, entry, record, run
from tests.db.stage7.edge_campus import campus as campus
from tests.db.stage7.test_m79 import NAMES
from tests.fake_keycloak import FakeKeycloak


def test_the_secret_opens_only_what_travels(campus: Campus, client: TestClient, stage7_db: Engine) -> None:
    campus.device.get(API + "me")
    secret, (helen,) = campus.store.fact("secret"), campus.store.people()
    hub = f"{API}edge-hub"

    def ask(items: list[object], auth: str = f"Edge {secret}", pass_: str = helen.secret) -> httpx2.Response:
        body = {"secret": pass_, "items": items}
        return client.post(f"{hub}/forward", json=body, headers={"Authorization": auth})

    assert ask([{"method": "GET", "path": "/me"}]).json()["items"][0]["outcome"] == "done"
    assert ask([{"method": "GET", "path": "/me"}], auth="Edge " + "x" * 64).status_code == 401
    assert ask([{"method": "GET", "path": "/me"}], auth="").status_code == 401
    assert ask([{"method": "GET", "path": "/me"}], pass_="y" * 43).json() == {"alive": False, "items": []}
    at = {"key": "k", "capturedAt": "2026-12-23T10:00:00Z", "body": {}}
    for item in (
        {"method": "GET", "path": "/health-profiles"},
        {"method": "GET", "path": "/me/../safeguarding-cases"},
        {"method": "GET", "path": "/edge-hub/state"},
        {"method": "POST", "path": "/visitor-passes", **at},
        {"method": "POST", "path": "/emergency-events/a/../../edge-nodes/end", **at},
        {"method": "POST", "path": "/gate-log?x=1", **at},
        {"method": "POST", "path": "/gate-log", "body": {}},
    ):
        assert ask([item]).status_code == 422, item
    from_device = campus.device.get(f"{hub}/state", headers={"Authorization": f"Edge {secret}"})
    assert from_device.status_code == 404
    forged = campus.device.post(API + "gate-log", json=entry(), headers={CSRF_HEADER: "x", "Idempotency-Key": "k"})
    assert forged.status_code == 403
    campus.cut()
    forged = campus.device.post(API + "gate-log", json=entry(), headers={CSRF_HEADER: "x", "Idempotency-Key": "k"})
    assert forged.status_code == 403 and campus.store.count()[0] == 0


def test_a_retired_server_forgets_everything(campus: Campus, client: TestClient) -> None:
    campus.device.get(API + "me")
    (node,) = read(client, "edge-nodes")
    send(client, "POST", f"edge-nodes/{node['id']}/retire", {"loseWaiting": True}, 200)
    with pytest.raises(Ended):
        run(campus.link.once())
    run(asyncio.wait_for(campus.link.run(), 20))
    assert campus.store.fact("secret") is None and campus.store.people() == [] and campus.store.served() == []


def test_a_code_works_once(client: TestClient, kc: FakeKeycloak, stage7_db: Engine, tmp_path: Path) -> None:
    owner(client, kc)
    code = send(client, "POST", "edge-nodes", NAMES, 201)["code"]

    def join_with(secret: str, value: str = code) -> int:
        return client.post(f"{API}edge-hub/join", json={"code": value, "secret": secret}).status_code

    assert join_with("a" * 64, "AAAA-AAAA-AAAA-AAAA") == 401
    assert join_with("a" * 64) == 201 and join_with("b" * 64) == 401
    waiting = {"Authorization": "Edge " + "a" * 64}
    assert client.get(f"{API}edge-hub/state", headers=waiting).json()["state"] == "pending"
    for path in ("report", "passes", "forward"):
        assert client.post(f"{API}edge-hub/{path}", json={}, headers=waiting).status_code == 403
    (node,) = read(client, "edge-nodes")
    send(client, "POST", f"edge-nodes/{node['id']}/code", None, 201)
    assert client.get(f"{API}edge-hub/state", headers=waiting).json()["state"] == "refused"


def test_app_files_and_a_broken_proxy(campus: Campus, monkeypatch: pytest.MonkeyPatch) -> None:
    page = {"accept": "text/html"}
    campus.store.keep("", "/index.html", "", {"content-type": "text/html"}, b"<app>")
    campus.line.status = 502
    assert campus.device.get("/gate", headers=page).text == "<app>"
    assert campus.device.get("/site/x/", headers=page).status_code == 503
    campus.line.status, campus.line.cut = 0, False
    campus.link._down_until = 0.0
    assert campus.device.get("/", headers={**page, "X-Nexus-Edge": "device"}).status_code == 404  # never in a circle


def test_nothing_on_the_disk_can_be_read(campus: Campus) -> None:
    device = campus.device
    device.get(API + "me")
    device.get(API + "people?search=Whitlock")
    campus.cut()
    record(campus, entry(vehiclePlate="TN99ZZ9999"))
    raw = b"".join(path.read_bytes() for path in (campus.folder / "data").iterdir())
    secret = campus.store.fact("secret")
    assert secret is not None
    for word in ("Helen", "helen.carter", "Whitlock", "TN99ZZ9999", "gate-log", secret, device.cookies[SESSION_COOKIE]):
        assert word.encode() not in raw
    with pytest.raises(Exception, match=""):
        Store(campus.folder / "data", b"\0" * 32).fact("secret")


def test_the_list_of_what_travels() -> None:
    assert all(change.merge_rule == "append-only" for change in CHANGES)
    modules = {change.module for change in CHANGES} | set(READS.values())
    assert set(get_args(ServedIn.model_fields["module_id"].annotation)) == modules
    assert [change.priority for change in CHANGES] == sorted(change.priority for change in CHANGES)
    for path in ("/me/", "/me/..", "/health-profiles", "/safeguarding-cases", "/invoices", "/people/a/b"):
        assert read_of(path) is None, path
    assert change_of("DELETE", "/gate-log") is None


@pytest.mark.parametrize("value", ["http://a.example", "https://a.example/x", "a.example", "https://a.example?x=1"])
def test_the_main_servers_address(value: str) -> None:
    check: Callable[[str], str] = hub_address
    with pytest.raises(ValueError, match="https"):
        check(value)
    assert check("https://main.example:8443/") == "https://main.example:8443"
