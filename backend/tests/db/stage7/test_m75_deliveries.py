"""Webhook worker (NEX-692, D292): signed, retried, given up; never an inner address; nothing of the content is kept."""

import asyncio
import base64
import hashlib
import hmac
import json
import logging
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any, cast

import httpx2
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from nexus.core.events import emit_event
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.modules.m07.channels import dev_channels
from nexus.modules.m75 import deliveries, sender
from nexus.settings import Settings
from nexus.workers.outbox import consumers, process_tenant
from tests.db.conftest import DbUrls
from tests.db.stage7 import OTHER, TENANT, audited, owner, read, send
from tests.db.stage7 import stage7_db as stage7_db
from tests.fake_keycloak import FakeKeycloak

HOOK = {"url": "https://hooks.riverside.example/nexus?k=1", "eventTypes": ["m17.roll.marked"]}
CTX = TenantContext(TENANT)
Sessions = async_sessionmaker[AsyncSession]


class World:
    """The worker against a receiver that answers as told; `at` is the worker's clock."""

    def __init__(self, urls: DbUrls, client: TestClient) -> None:
        self.urls, self.vault = urls, cast(FastAPI, client.app).state.vault
        self.settings = Settings(environment="test", region="in", database_url=urls.app_url)  # type: ignore[arg-type]
        self.calls: list[httpx2.Request] = []
        self.status: int | None = 204
        self.address = "93.184.216.34"
        self.at = datetime.now(UTC) + timedelta(minutes=1)  # a slow machine must not overtake it

    def _run(self, work: Callable[[Sessions], Any]) -> Any:
        async def run() -> Any:
            engine = create_async_engine(self.urls.app_url)
            try:
                return await work(async_sessionmaker(engine, expire_on_commit=False))
            finally:
                await engine.dispose()

        return asyncio.run(run(), loop_factory=asyncio.SelectorEventLoop)

    def emit(self, kind: str = "m17.roll.marked", tenant: str = TENANT) -> None:
        async def work(sessions: Sessions) -> None:
            ctx = TenantContext(tenant)
            cell = self.settings.model_copy(update={"region": "in" if tenant == TENANT else "us"})
            async with tenant_transaction(sessions, ctx, cell) as session:
                payload = {"attendanceSessionId": "ats-1"}
                await emit_event(session, ctx, event_type=kind, actor_id=None, correlation_id="c-1", payload=payload)
            await process_tenant(sessions, cell, tenant, consumers(dev_channels()))

        self._run(work)

    def answer(self, request: httpx2.Request) -> httpx2.Response:
        self.calls.append(request)
        if self.status is None:
            raise httpx2.ConnectError("refused by hooks.riverside.example")
        return httpx2.Response(self.status, headers={"Location": "https://10.0.0.1/"}, content=b"their answer")

    async def find(self, host: str) -> list[str]:
        assert host == "hooks.riverside.example"
        return [self.address]

    def deliver(self, later: timedelta = timedelta()) -> int:
        self.at += later

        async def work(sessions: Sessions) -> int:
            async with httpx2.AsyncClient(transport=httpx2.MockTransport(self.answer)) as http:
                return await deliveries.deliver_tenant(
                    sessions, self.settings, self.vault, http, CTX, self.at, self.find
                )

        return cast(int, self._run(work))


@pytest.fixture
def world(client: TestClient, kc: FakeKeycloak, stage7_db: Engine, test_db: DbUrls) -> World:
    owner(client, kc)
    return World(test_db, client)


def test_a_signed_event_arrives_once(
    client: TestClient, world: World, stage7_db: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    secret = send(client, "POST", "webhook-subscriptions", HOOK, 201)["secret"]
    world.emit("m02.user.invited")  # nobody listens to this one
    world.emit()
    caplog.clear()
    assert world.deliver() == 1 and world.deliver() == 0
    assert "k=1" not in caplog.text and "their answer" not in caplog.text
    [call] = world.calls
    assert str(call.url) == "https://93.184.216.34/nexus?k=1" and call.headers["host"] == "hooks.riverside.example"
    assert call.extensions["sni_hostname"] == "hooks.riverside.example"
    signed = f"{call.headers['webhook-id']}.{call.headers['webhook-timestamp']}.".encode() + call.content
    expected = base64.b64encode(hmac.new(secret.encode(), signed, hashlib.sha256).digest()).decode()
    assert call.headers["webhook-signature"] == f"v1,{expected}"
    body = json.loads(call.content)
    assert body["eventType"] == "m17.roll.marked" and body["payload"] == {"attendanceSessionId": "ats-1"}
    assert set(body) == {"eventId", "eventType", "occurredAt", "payload", "schemaVersion", "tenantId"}
    [row] = read(client, "webhook-deliveries")
    assert (row["status"], row["attempt"], row["responseStatus"], row["eventId"]) == (
        "delivered",
        1,
        204,
        body["eventId"],
    )
    with stage7_db.connect() as conn:
        assert "their answer" not in str(conn.execute(text("SELECT * FROM webhook_deliveries")).all())


def test_retries_then_a_dead_letter(client: TestClient, world: World) -> None:
    send(client, "POST", "webhook-subscriptions", HOOK, 201)
    world.emit()
    world.status = 503
    seen = []
    for minutes in (0, 1, 5):
        assert world.deliver(timedelta(minutes=minutes)) == 1
        [row] = read(client, "webhook-deliveries")
        seen.append((row["status"], row["attempt"], row["responseStatus"]))
        assert world.deliver() == 0
    assert seen == [("failed", 1, 503), ("failed", 2, 503), ("failed", 3, 503)]
    world.status = None
    assert world.deliver(timedelta(minutes=25)) == 1
    [row] = read(client, "webhook-deliveries")
    assert (row["status"], row["attempt"], row["responseStatus"]) == ("pending", 5, None)
    assert world.deliver(timedelta(hours=2)) == 1
    [row] = read(client, "webhook-deliveries")
    assert (row["status"], row["attempt"], row["nextAttemptAt"]) == ("abandoned", 5, None)
    assert world.deliver(timedelta(days=1)) == 0 and len(world.calls) == 5
    assert len({call.headers["webhook-id"] for call in world.calls}) == 1
    assert world.deliver(timedelta(days=31)) == 0 and read(client, "webhook-deliveries") == []


def test_an_address_is_switched_off(
    client: TestClient, world: World, stage7_db: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    send(client, "POST", "webhook-subscriptions", HOOK, 201)
    [hook] = read(client, "webhook-subscriptions")
    world.emit()
    world.status = 410
    assert world.deliver() == 1
    [hook] = read(client, "webhook-subscriptions")
    assert (hook["status"], hook["disabledReason"]) == ("disabled", "gone")
    with stage7_db.connect() as conn:
        assert audited(conn, hook["id"]) == ["status", "disabledReason"]
    world.emit()  # nothing is kept for it now
    assert world.deliver() == 0

    send(client, "POST", f"webhook-subscriptions/{hook['id']}/status", {"status": "active"}, 200)
    monkeypatch.setattr(deliveries, "GIVE_UP", 3)
    world.status = 500
    with stage7_db.begin() as conn:
        conn.execute(text("UPDATE webhook_subscriptions SET max_attempts = 1"))
    for state in ("active", "disabled"):
        world.emit()
        assert world.deliver(timedelta(seconds=5)) == 1
        [hook] = read(client, "webhook-subscriptions")
        assert hook["status"] == state
    assert hook["disabledReason"] == "too_many_failures"


def test_a_paused_address_waits(client: TestClient, world: World) -> None:
    send(client, "POST", "webhook-subscriptions", HOOK, 201)
    [hook] = read(client, "webhook-subscriptions")
    world.emit()
    path = f"webhook-subscriptions/{hook['id']}/status"
    send(client, "POST", path, {"status": "paused"}, 200)
    assert world.deliver() == 0
    send(client, "POST", path, {"status": "active"}, 200)
    assert world.deliver() == 1


def test_no_inner_address_and_no_other_address(client: TestClient, world: World) -> None:
    send(client, "POST", "webhook-subscriptions", HOOK, 201)
    world.emit()
    world.address = "169.254.169.254"
    assert world.deliver() == 1 and world.calls == []
    world.address, world.status = "93.184.216.34", 302
    assert world.deliver(timedelta(minutes=1)) == 1 and len(world.calls) == 1  # the redirect is not followed
    [row] = read(client, "webhook-deliveries")
    assert (row["status"], row["responseStatus"]) == ("failed", 302)


@pytest.mark.parametrize(
    "address",
    [
        *("10.1.2.3", "127.0.0.1", "169.254.169.254", "172.16.0.1", "192.168.1.1", "100.64.0.1", "0.0.0.0"),  # noqa: S104
        *("224.0.0.1", "255.255.255.255", "::1", "fe80::1", "fd00::1", "::ffff:10.0.0.1", "64:ff9b::a00:1"),
        *("2002:a00:1::", "2001:0:a00:1::", "ff02::1", "fe80::1%eth0", "nope"),
    ],
)
def test_inner_addresses_are_not_public(address: str) -> None:
    assert not sender.is_public(address)


def test_public_addresses() -> None:
    assert sender.is_public("93.184.216.34") and sender.is_public("2606:4700:4700::1111")


def test_only_the_own_tenants_events(client: TestClient, world: World) -> None:
    send(client, "POST", "webhook-subscriptions", HOOK, 201)
    world.emit(tenant=OTHER)
    assert world.deliver() == 0 and read(client, "webhook-deliveries") == []
