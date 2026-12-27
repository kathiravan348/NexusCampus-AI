"""M92 recorder health (NEX-867, D348): only allowed networks, problems with a start and an end, told once."""

import asyncio
import json
from datetime import UTC, datetime, timedelta
from ipaddress import IPv4Network
from typing import Any
from uuid import uuid4

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import HttpVault
from nexus.modules.m92 import health, probe
from nexus.modules.m92.models import FIELD
from nexus.modules.m92.probe import Report, Seen
from nexus.settings import get_settings
from tests.db.conftest import DbUrls
from tests.db.stage7 import TENANT, owner, read, send
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m92 import ACCESS, RECORDER, camera
from tests.db.test_vault_keys import _real_vault_ready
from tests.fake_keycloak import FakeKeycloak


class Watch:
    """Runs the job as the app role; `says` is what every recorder answers."""

    def __init__(self, client: TestClient, urls: DbUrls, monkeypatch: pytest.MonkeyPatch) -> None:
        self.client, self.urls = client, urls
        self.says, self.asked = Report("ok"), list[probe.Access]()
        self.now = datetime.now(UTC)

        async def ask(http: object, protocol: str, access: probe.Access) -> Report:
            self.asked.append(access)
            return self.says

        monkeypatch.setattr(probe, "ask", ask)

    def run(self, minutes: int = 5, network: str = "192.168.10.0/24") -> int:
        self.now += timedelta(minutes=minutes)
        settings = get_settings().model_copy(update={"camera_networks": [IPv4Network(network)]})
        app: Any = self.client.app

        async def work() -> int:
            engine = create_async_engine(self.urls.app_url)
            sessions = async_sessionmaker(engine, expire_on_commit=False)
            try:
                async with httpx2.AsyncClient() as http:
                    cipher = app.state.field_cipher
                    return await health.check_tenant(sessions, settings, cipher, http, TENANT, self.now)
            finally:
                await engine.dispose()

        return asyncio.run(work(), loop_factory=asyncio.SelectorEventLoop)

    def open(self) -> set[tuple[str | None, str]]:
        rows = read(self.client, "camera-problems")
        return {(row["cameraId"], row["kind"]) for row in rows if row["endedAt"] is None}


@pytest.fixture
def watch(
    client: TestClient, kc: FakeKeycloak, stage7_db: Engine, test_db: DbUrls, monkeypatch: pytest.MonkeyPatch
) -> Watch:
    owner(client, kc)
    return Watch(client, test_db, monkeypatch)


def told(conn: Any) -> list[dict[str, Any]]:
    stmt = text("SELECT payload FROM domain_events_outbox WHERE event_type = :e ORDER BY occurred_at")
    return list(conn.execute(stmt, {"e": health.EVENT}).scalars())


def test_only_allowed_networks(watch: Watch) -> None:
    send(watch.client, "POST", "camera-recorders", RECORDER, 201)
    assert watch.run(network="192.168.11.0/24") == 1 and watch.asked == []
    (row,) = read(watch.client, "camera-recorders")
    assert row["health"] == "unreachable"
    assert watch.run() == 1
    assert [vars(access) for access in watch.asked] == [{**ACCESS, "video_path": None}]
    # Not twice within five minutes.
    assert watch.run(minutes=2) == 0
    empty = get_settings().model_copy(update={"camera_networks": []})
    nothing: Any = None
    assert asyncio.run(health.check_all(nothing, empty, watch.now)) == 0


def test_problems_begin_are_told_once_and_end(watch: Watch, stage7_db: Engine) -> None:
    recorder = send(watch.client, "POST", "camera-recorders", RECORDER, 201)["id"]
    one = send(watch.client, "POST", "cameras", camera(recorder), 201)["id"]
    two = send(watch.client, "POST", "cameras", camera(recorder, channel=2), 201)["id"]
    watch.says = Report("ok", 240, {1: Seen(True, True, None), 2: Seen(False, True, True)})
    watch.run()
    # A camera without a signal is offline, not covered.
    wrong = {(None, "clock"), (one, "offline"), (two, "covered"), (two, "gap")}
    assert watch.open() == wrong
    (row,) = read(watch.client, "camera-recorders")
    assert (row["health"], row["clockOffsetSeconds"]) == ("ok", 240)
    assert row["reports"] == ["clock", "signal", "picture", "recording"]
    with stage7_db.connect() as conn:
        assert told(conn) == []
    watch.run()
    watch.run()
    watch.run()
    assert watch.open() == wrong
    with stage7_db.connect() as conn:
        (event,) = told(conn)
        assert event["recipientPersonIds"] and event["values"] == {} and event["channels"] == ["push"]
        kept = str(conn.execute(text("SELECT * FROM domain_events_outbox")).all())
        assert "192.168.10.20" not in kept and "Front gate" not in kept
    # A silent recorder says nothing about its cameras: their problems stay open.
    watch.says = Report("unreachable")
    watch.run()
    assert watch.open() == wrong | {(None, "offline")}
    watch.says = Report("sign_in_refused")
    watch.run()
    assert watch.open() == wrong | {(None, "sign_in")}
    watch.says = Report("ok", 2, {1: Seen(False, False, False), 2: Seen(False, False, False)})
    watch.run()
    assert watch.open() == set()
    assert len(read(watch.client, "camera-problems")) == 6


def test_what_a_person_switches_off_is_not_wrong(watch: Watch) -> None:
    recorder = send(watch.client, "POST", "camera-recorders", RECORDER, 201)["id"]
    one = send(watch.client, "POST", "cameras", camera(recorder), 201)["id"]
    watch.says = Report("ok", 0, {1: Seen(True)})
    watch.run()
    assert watch.open() == {(one, "offline")}
    send(watch.client, "PATCH", f"cameras/{one}", {"name": "Front gate", "active": False}, 200)
    assert watch.open() == set()
    watch.run()
    assert watch.open() == set()
    watch.says = Report("unreachable")
    watch.run()
    changed = send(
        watch.client,
        "PATCH",
        f"camera-recorders/{recorder}",
        {"name": "Main", "active": True, "access": {**ACCESS, "port": 81}},
        200,
    )
    assert changed["health"] is None and changed["checkedAt"] is None and watch.open() == set()
    send(watch.client, "PATCH", f"camera-recorders/{recorder}", {"name": "Main", "active": False, "access": None}, 200)
    assert watch.run() == 0


def test_a_change_during_the_check_wins(watch: Watch, stage7_db: Engine, monkeypatch: pytest.MonkeyPatch) -> None:
    recorder = send(watch.client, "POST", "camera-recorders", RECORDER, 201)["id"]

    async def ask(*_: object) -> Report:
        with stage7_db.begin() as conn:
            conn.execute(text("UPDATE camera_recorders SET active = false WHERE id = :r"), {"r": recorder})
        return Report("unreachable")

    monkeypatch.setattr(probe, "ask", ask)
    watch.run()
    assert watch.open() == set() and read(watch.client, "camera-recorders")[0]["health"] is None


def test_the_whole_job_with_the_real_key_store(
    watch: Watch, stage7_db: Engine, test_db: DbUrls, monkeypatch: pytest.MonkeyPatch
) -> None:
    """OpenBao, the database and a real socket together; the throwaway key is destroyed at the end."""
    if not _real_vault_ready():
        pytest.skip("dev Vault not running (uv run --project backend nexus-compose-up)")
    monkeypatch.undo()
    recorder = send(watch.client, "POST", "camera-recorders", {**RECORDER, "protocol": "rtsp"}, 201)["id"]
    key = f"tenant-test-m92-{uuid4().hex[:12]}"
    monkeypatch.setattr(health, "key_name", lambda tenant, purpose: key)
    asked: list[bytes] = []

    async def serve(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        asked.append(await reader.readuntil(b"\r\n\r\n"))
        writer.write(b"RTSP/1.0 200 OK\r\nCSeq: 1\r\n\r\n")
        await writer.drain()
        writer.close()

    async def work() -> int:
        server = await asyncio.start_server(serve, "127.0.0.1", 0)
        here = {**ACCESS, "address": "127.0.0.1", "port": server.sockets[0].getsockname()[1]}
        engine = create_async_engine(test_db.app_url)
        async with server, httpx2.AsyncClient(timeout=10) as http:
            vault = HttpVault(get_settings(), http)
            await vault.create_key(key)
            try:
                sealed = await FieldCipher(vault).encrypt(key, FIELD, json.dumps(here))
                with stage7_db.begin() as conn:
                    conn.execute(text("UPDATE camera_recorders SET access = :a"), {"a": sealed})
                settings = get_settings().model_copy(update={"camera_networks": [IPv4Network("127.0.0.0/8")]})
                sessions = async_sessionmaker(engine, expire_on_commit=False)
                return await health.check_all(sessions, settings, datetime.now(UTC))
            finally:
                await vault.destroy(key)
                await engine.dispose()

    assert asyncio.run(work(), loop_factory=asyncio.SelectorEventLoop) == 1
    assert len(asked) == 1 and b"only-for-this-test" not in asked[0]
    (row,) = read(watch.client, "camera-recorders")
    assert (row["id"], row["health"], row["reports"]) == (recorder, "ok", [])
    assert watch.open() == set()
