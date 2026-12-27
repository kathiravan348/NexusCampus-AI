"""The local demo (NEX-887, D356): it writes to `nexus_demo` only, and its key store is never initialised twice."""

import asyncio
import json
from pathlib import Path
from typing import Any

import httpx2
import pytest
import uvicorn
from pydantic import SecretStr

from nexus.devtools import demo_keys, demo_stack
from nexus.devtools.demo_keys import DemoKeys, DemoKeysError
from nexus.settings import BACKEND_ROOT, Settings

OWNER = "postgresql+psycopg://nexus:own%40er@127.0.0.1:55432/"
APP = "postgresql+psycopg://nexus_app:app@127.0.0.1:55432/"


def settings(name: str = "nexus_demo", **changes: Any) -> Settings:
    values: dict[str, Any] = {
        "environment": "dev",
        "database_url": SecretStr(APP + name),
        "migrate_database_url": SecretStr(OWNER + name),
        "redis_url": SecretStr("redis://127.0.0.1:56379/0"),
        **changes,
    }
    return Settings(_env_file=None, **values)


class FakeBao:
    """The calls of a new key store, with its state; it answers like OpenBao 2.7."""

    def __init__(self) -> None:
        self.initialized = False
        self.sealed = True
        self.root_valid = False
        self.app_valid = False
        self.calls: list[str] = []
        self.fail_on = ""
        self.warming = 0

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        route = request.url.path.removeprefix("/v1/")
        self.calls.append(route)
        body = json.loads(request.content) if request.content else {}
        root = self.root_valid and request.headers.get("X-Vault-Token") == "root-secret"
        if route == self.fail_on:
            return httpx2.Response(500, json={"errors": ["root-secret"]})
        if route == "sys/init" and request.method == "GET":
            return httpx2.Response(200, json={"initialized": self.initialized})
        if route == "sys/init":
            self.initialized = self.root_valid = True
            return httpx2.Response(200, json={"keys_base64": ["unseal-secret"], "root_token": "root-secret"})
        if route == "sys/seal-status":
            return httpx2.Response(200, json={"sealed": self.sealed})
        if route == "sys/unseal":
            self.sealed = body["key"] != "unseal-secret"
            self.warming = 2
            return httpx2.Response(200, json={"sealed": self.sealed})
        if route == "sys/health" and self.warming:
            self.warming -= 1
            return httpx2.Response(429)
        if route == "sys/health":
            return httpx2.Response(200, json={})
        if self.warming:
            return httpx2.Response(500, json={"errors": ["local node not active"]})
        if route == "auth/token/renew-self":
            fits = self.app_valid and request.headers.get("X-Vault-Token") == "app-secret"
            return httpx2.Response(200 if fits else 403, json={})
        if not root:
            return httpx2.Response(403, json={})
        if route == "sys/mounts":
            return httpx2.Response(200, json={"data": {}})
        if route == "auth/token/create-orphan":
            self.app_valid = True
            return httpx2.Response(200, json={"auth": {"client_token": "app-secret"}})
        if route == "auth/token/revoke-self":
            self.root_valid = False
        return httpx2.Response(204)


def keys(bao: FakeBao, path: Path) -> DemoKeys:
    return DemoKeys("http://127.0.0.1:1", httpx2.Client(transport=httpx2.MockTransport(bao)), path)


@pytest.fixture(autouse=True)
def no_pause(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(demo_keys, "READY_PAUSE", 0)


def test_first_start_keeps_the_keys_and_drops_the_root_token(tmp_path: Path) -> None:
    bao, path = FakeBao(), tmp_path / "s" / "keys.json"
    assert keys(bao, path).open() == "app-secret"
    assert json.loads(path.read_text()) == {"unseal_key": "unseal-secret", "app_token": "app-secret"}
    assert not bao.root_valid
    assert [p.name for p in path.parent.iterdir()] == ["keys.json"]


def test_a_later_start_only_unseals(tmp_path: Path) -> None:
    bao, path = FakeBao(), tmp_path / "keys.json"
    keys(bao, path).open()
    bao.sealed, bao.calls = True, []
    assert keys(bao, path).open() == "app-secret"
    health = ["sys/health"] * 3
    assert bao.calls == ["sys/init", "sys/seal-status", "sys/unseal", *health, "auth/token/renew-self"]


@pytest.mark.parametrize("step", ["sys/mounts/transit", "auth/token/create-orphan", "auth/token/revoke-self"])
def test_an_interrupted_first_start_is_finished_by_the_next(tmp_path: Path, step: str) -> None:
    bao, path = FakeBao(), tmp_path / "keys.json"
    bao.fail_on = step
    with pytest.raises(DemoKeysError) as error:
        keys(bao, path).open()
    assert "secret" not in str(error.value)
    bao.fail_on = ""
    assert keys(bao, path).open() == "app-secret"
    assert "root_token" not in json.loads(path.read_text())


def test_a_missing_key_file_never_initialises_again(tmp_path: Path) -> None:
    bao, path = FakeBao(), tmp_path / "keys.json"
    keys(bao, path).open()
    path.unlink()
    bao.calls = []
    with pytest.raises(DemoKeysError, match="put the file back"):
        keys(bao, path).open()
    assert bao.calls == ["sys/init"]


def test_a_removed_volume_is_not_hidden_by_new_keys(tmp_path: Path) -> None:
    path = tmp_path / "keys.json"
    keys(FakeBao(), path).open()
    before = path.read_text()
    with pytest.raises(DemoKeysError, match="volume was removed"):
        keys(FakeBao(), path).open()
    assert path.read_text() == before


def test_guard_accepts_only_the_local_demo_database() -> None:
    demo_stack.guard(settings())
    elsewhere = SecretStr("postgresql+psycopg://nexus@db.example.test/nexus_demo")
    for wrong in (
        settings("nexus"),
        settings(database_url=SecretStr(APP + "nexus")),
        settings(migrate_database_url=elsewhere),
        settings(environment="prod"),
        settings(environment="test"),
    ):
        with pytest.raises(demo_stack.DemoRefused):
            demo_stack.guard(wrong)


def test_the_demo_shares_no_store_with_development(monkeypatch: pytest.MonkeyPatch) -> None:
    base = settings("nexus")
    for name, value in demo_stack.demo_environment(base, "http://127.0.0.1:57421", "app-secret").items():
        monkeypatch.setenv(name, value)
    demo = Settings(_env_file=None)
    demo_stack.guard(settings(database_url=demo.database_url, migrate_database_url=demo.migrate_database_url))
    assert demo.migrate_database_url.get_secret_value() == OWNER + "nexus_demo"
    assert demo.redis_url.get_secret_value() == "redis://127.0.0.1:56379/1"
    for name in ("vault_url", "s3_bucket", "keycloak_realm", "api_public_url", "port"):
        assert getattr(demo, name) != getattr(base, name), name
    assert (demo.ai_provider, demo.telemetry_enabled, demo.agent_commands_enabled) == ("fake", False, False)


def test_the_api_runs_on_a_loop_the_database_driver_accepts() -> None:
    factory = uvicorn.Config("nexus.main:create_app", loop=demo_stack.LOOP).get_loop_factory()
    assert factory is asyncio.SelectorEventLoop


def test_git_ignores_the_secrets() -> None:
    ignored = (BACKEND_ROOT.parent / ".gitignore").read_text(encoding="utf-8").splitlines()
    assert f"backend/{demo_stack.SECRETS.parent.name}/" in ignored
