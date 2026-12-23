"""Public API (D291): a client signs in, reads what it was given and nothing else, and is stopped at once."""

import base64
import json
import types
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from pathlib import Path
from typing import Any, cast

import httpx2
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.permissions import CATALOGUE, CLIENT_CODES
from nexus.devtools import sdk
from nexus.modules.m12.ratelimit import Limited, Window
from nexus.modules.m75 import tokens
from nexus.modules.m75.openapi import public_document, public_routes
from tests.db.stage7 import API, TENANT, owner, send, staff_of
from tests.db.stage7 import stage7_db as stage7_db
from tests.fake_keycloak import FakeKeycloak

SURFACE = Path(__file__).parents[2] / "security" / "public_api_v1.txt"
SECRET = "0123456789abcdef" * 4


class Counting:
    """Fixed windows in memory."""

    def __init__(self) -> None:
        self.counts: dict[tuple[str, str], int] = {}

    async def hit(self, windows: tuple[Window, ...], ip: str, form_id: str) -> None:
        for window in windows:
            key = (window.scope, form_id if window.scope == "form" else ip)
            self.counts[key] = self.counts.get(key, 0) + 1
            if self.counts[key] > window.limit:
                raise Limited(window.seconds)


@pytest.fixture
def app(client: TestClient) -> FastAPI:
    return cast(FastAPI, client.app)


@pytest.fixture
def limits(app: FastAPI) -> Iterator[Counting]:
    app.state.client_limiter = Counting()
    yield app.state.client_limiter
    del app.state.client_limiter


def add_client(engine: Engine, codes: list[str], per_minute: int = 6000, name: str = "all") -> str:
    """A client of Riverside with these rights everywhere in its group; returns its public id."""
    now = datetime.now(UTC) - timedelta(minutes=1)
    with engine.begin() as conn:
        grants = json.dumps([{"code": code, "kind": "tenant", "targetId": None} for code in codes])
        conn.execute(
            text(
                "INSERT INTO api_clients (id, tenant_id, name, client_id, scopes, grants, status, "
                "rate_limit_per_minute, secret_hash, secret_last4, secret_rotated_at, created_by_staff_profile_id, "
                "created_at) VALUES "
                "(:id, :t, 'Demo', :c, :s, CAST(:g AS jsonb), 'active', :r, :h, :l, :n, :p, :n)"
            ),
            {
                "id": f"m75-apc-{name}",
                "t": TENANT,
                "c": f"nxc_{name.ljust(20, '0')}",
                "s": codes[:50],
                "g": grants,
                "r": per_minute,
                "h": sha256(SECRET.encode()).hexdigest(),
                "l": SECRET[-4:],
                "n": now,
                "p": staff_of(conn),
            },
        )
    return f"nxc_{name.ljust(20, '0')}"


def sign_in(client: TestClient, client_id: str, secret: str = SECRET, **more: str) -> httpx2.Response:
    form = {"grant_type": "client_credentials", "client_id": client_id, "client_secret": secret, **more}
    return client.post(f"{API}oauth/token", data=form)


def bearer(answer: httpx2.Response) -> dict[str, str]:
    assert answer.status_code == 200, answer.text
    return {"Authorization": f"Bearer {answer.json()['access_token']}"}


def code_of(response: httpx2.Response) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


def test_a_client_made_in_the_hub_reads_only_what_it_was_given(
    client: TestClient, kc: FakeKeycloak, stage7_db: Engine, limits: Counting
) -> None:
    owner(client, kc)
    body = {"name": "Reader", "scopes": ["m01.institution.read"], "rateLimitPerMinute": 60}
    made = send(client, "POST", "api-clients", body, 201)
    client.cookies.clear()
    answer = sign_in(client, made["clientId"], made["secret"])
    assert answer.headers["cache-control"] == "no-store"
    assert {k: v for k, v in answer.json().items() if k != "access_token"} == {
        "token_type": "Bearer",
        "expires_in": 900,
        "scope": "m01.institution.read",
    }
    basic = base64.b64encode(f"{made['clientId']}:{made['secret']}".encode()).decode()
    again = client.post(
        f"{API}oauth/token", data={"grant_type": "client_credentials"}, headers={"Authorization": f"Basic {basic}"}
    )
    head = bearer(again)
    found = client.get(f"{API}tenant", headers=head)
    assert found.status_code == 200 and {i["tenantId"] for i in found.json()["institutions"]} == {TENANT}

    assert code_of(client.get(f"{API}learners", headers=head)) == (403, "forbidden")
    assert code_of(client.get(f"{API}fee-payments", headers=head)) == (403, "forbidden")
    assert code_of(client.get(f"{API}api-clients", headers=head)) == (403, "forbidden")
    assert code_of(client.get(f"{API}me", headers=head)) == (403, "forbidden")
    write = client.post(f"{API}api-clients", json=body, headers={**head, "Idempotency-Key": "k-1"})
    assert code_of(write) == (403, "forbidden")
    with stage7_db.connect() as conn:
        rows = conn.execute(
            text("SELECT actor_kind, actor_id FROM audit_events WHERE action = 'm75.apiClient.signedIn'")
        ).all()
        own = conn.scalar(text("SELECT id FROM api_clients WHERE client_id = :c"), {"c": made["clientId"]})
        assert ("api_client", own) in {tuple(r) for r in rows}


def test_a_client_is_stopped_at_once(client: TestClient, stage7_db: Engine, limits: Counting) -> None:
    name = add_client(stage7_db, ["m01.institution.read"])
    head = bearer(sign_in(client, name))
    path = f"{API}tenant"
    for change, back in (
        ("status = 'suspended'", "status = 'active'"),
        ("secret_hash = repeat('a', 64)", f"secret_hash = '{sha256(SECRET.encode()).hexdigest()}'"),
        ("status = 'revoked', revoked_at = now()", "status = 'active', revoked_at = NULL"),
    ):
        assert client.get(path, headers=head).status_code == 200
        with stage7_db.begin() as conn:
            conn.execute(text(f"UPDATE api_clients SET {change} WHERE client_id = :c"), {"c": name})  # noqa: S608
        refused = client.get(path, headers=head)
        assert code_of(refused) == (401, "unauthorized") and refused.headers["www-authenticate"] == "Bearer"
        assert sign_in(client, name).json() == {"error": "invalid_client"}
        with stage7_db.begin() as conn:
            conn.execute(text(f"UPDATE api_clients SET {back} WHERE client_id = :c"), {"c": name})  # noqa: S608
    with stage7_db.begin() as conn:
        conn.execute(
            text("UPDATE entitlements SET enabled = false WHERE tenant_id = :t AND module_id = 'M75'"), {"t": TENANT}
        )
    try:
        assert code_of(client.get(path, headers=head))[1] == "module_disabled"
        assert sign_in(client, name).status_code == 401
    finally:
        with stage7_db.begin() as conn:
            conn.execute(
                text("UPDATE entitlements SET enabled = true WHERE tenant_id = :t AND module_id = 'M75'"), {"t": TENANT}
            )


def test_sign_in_refuses_everything_else_alike(client: TestClient, stage7_db: Engine, limits: Counting) -> None:
    name = add_client(stage7_db, ["m01.institution.read"])
    unknown = sign_in(client, "nxc_" + "0" * 20)
    wrong = sign_in(client, name, "f" * 64)
    assert (
        (unknown.status_code, unknown.json()) == (wrong.status_code, wrong.json()) == (401, {"error": "invalid_client"})
    )
    assert sign_in(client, name, scope="m13.learner.read").json() == {"error": "invalid_scope"}
    url, good = f"{API}oauth/token", {"client_id": name, "client_secret": SECRET}
    assert client.post(url, data=good).json() == {"error": "invalid_request"}
    assert client.post(url, data={**good, "grant_type": "password"}).json() == {"error": "unsupported_grant_type"}
    assert client.post(url, json={**good, "grant_type": "client_credentials"}).status_code == 400
    assert sign_in(client, name, "x" * 5000).status_code == 400
    twice = f"grant_type=client_credentials&client_id={name}&client_secret={SECRET}&client_secret=x"
    form = {"Content-Type": "application/x-www-form-urlencoded"}
    assert client.post(url, content=twice, headers=form).status_code == 400
    assert sign_in(client, name + "\x00").status_code == 401
    for _ in range(30):
        last = sign_in(client, name, "f" * 64)
    assert last.status_code == 429 and last.headers["retry-after"] == "600"


def test_a_token_cannot_be_changed_or_kept(
    client: TestClient, app: FastAPI, stage7_db: Engine, limits: Counting
) -> None:
    name = add_client(stage7_db, ["m01.institution.read"])
    head = bearer(sign_in(client, name))
    token = head["Authorization"].removeprefix("Bearer ")
    parts = token.split(".")
    signer = app.state.grant_signer
    old = tokens.issue(signer, TENANT, "m75-apc-all", "a" * 64, datetime.now(UTC) - timedelta(minutes=16))
    grant = signer.issue(TENANT, "m75-apc-all", parts[3], datetime.now(UTC) + timedelta(minutes=5))
    changed = [
        ".".join([parts[0], "ten-nb", *parts[2:]]),
        ".".join([*parts[:4], str(int(parts[4]) + 900), parts[5]]),
        token[:-2] + "é",
        f"nat1.{grant.split('.', 1)[1]}",
        old,
        "nat1.a.b",
    ]
    for value in changed:
        raw = {b"Authorization": b"Bearer " + value.encode("latin-1")}
        assert client.get(f"{API}tenant", headers=raw).status_code == 401, value


def test_limits_count_for_the_client_and_the_institution(
    client: TestClient, stage7_db: Engine, limits: Counting, monkeypatch: pytest.MonkeyPatch
) -> None:
    slow = bearer(sign_in(client, add_client(stage7_db, ["m01.institution.read"], 10, "slow")))
    other = bearer(sign_in(client, add_client(stage7_db, ["m01.institution.read"], 6000, "other")))
    answers = [client.get(f"{API}tenant", headers=slow) for _ in range(11)]
    assert [a.status_code for a in answers] == [200] * 10 + [429]
    assert code_of(answers[-1]) == (429, "rate_limited") and answers[-1].headers["retry-after"] == "60"
    assert client.get(f"{API}tenant", headers=other).status_code == 200
    monkeypatch.setattr(tokens, "TENANT_PER_MINUTE", 5)
    assert client.get(f"{API}tenant", headers=other).status_code == 429


def test_the_open_surface_is_the_reviewed_one(app: FastAPI) -> None:
    """Opening a read to clients, or closing one of version 1, is a decision: change the list on purpose (D291)."""
    now = "".join(f"{path} {' '.join(rights)}\n" for path, rights in public_routes(app).items())
    assert now == SURFACE.read_text(encoding="utf-8")
    assert not CLIENT_CODES & {p.code for p in CATALOGUE if p.sensitive or p.module_id == "M75"}


def test_every_open_read_works_for_a_client(
    client: TestClient, app: FastAPI, stage7_db: Engine, limits: Counting
) -> None:
    head = bearer(sign_in(client, add_client(stage7_db, sorted(CLIENT_CODES))))
    odd = {}
    for path in public_routes(app):
        response = client.get(path.replace("{", "none-").replace("}", "").replace(":path", ""), headers=head)
        off = response.status_code == 403 and code_of(response)[1] == "module_disabled"
        if not off and response.status_code not in (200, 400, 404, 422):
            odd[path] = (response.status_code, response.text[:120])
    assert not odd, "\n".join(f"{path} {what}" for path, what in odd.items())


def test_the_generated_client_reads(client: TestClient, app: FastAPI, stage7_db: Engine, limits: Counting) -> None:
    name = add_client(stage7_db, ["m01.institution.read"])
    document = public_document(app)
    assert client.get(f"{API}openapi.json").json() == document
    assert "ApiClientOut" not in document["components"]["schemas"] and f"{API}learners" in document["paths"]
    module: Any = types.ModuleType("nexuscampus")
    exec(compile(sdk.python(document), "nexuscampus.py", "exec"), module.__dict__)  # noqa: S102 — our own output

    def through(self: Any, path: str, body: bytes | None = None, token: str = "") -> bytes:
        form = {"Content-Type": "application/x-www-form-urlencoded"}
        head = {"Authorization": f"Bearer {token}"} if token else form
        return client.request("POST" if body else "GET", path, content=body, headers=head).content

    module.Transport._send = through
    campus = module.NexusCampus("https://campus.example", name, SECRET)
    assert campus.tenant()["institutions"][0]["tenantId"] == TENANT
    with pytest.raises(ValueError, match="https"):
        module.NexusCampus("http://campus.example", name, SECRET)
    assert "learnersById(id: string): Promise<LearnerOut>" in sdk.typescript(document)
