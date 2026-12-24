"""Nobody can give, take or define more than they hold themselves (NEX-874, D314)."""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.test_m02_api import csrf
from tests.fake_keycloak import FakeKeycloak

MAIN = {"kind": "campus", "targetId": "cmp-ls-main"}
OTHER = {"kind": "campus", "targetId": "nex874-cmp"}
WHOLE = {"kind": "institution", "targetId": "ins-ls"}
OWNER, ADMIN, TEACHER = "role-ls-owner", "role-ls-admin", "role-ls-teacher"
CLEAN_UP = (
    "DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'nex874.%')",
    "DELETE FROM role_assignments WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'nex874.%')",
    "CREATE TEMP TABLE gone ON COMMIT DROP AS SELECT person_id FROM users WHERE email LIKE 'nex874.%'",
    "DELETE FROM users WHERE email LIKE 'nex874.%'",
    "DELETE FROM people WHERE id IN (SELECT person_id FROM gone)",
    "DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE name LIKE 'NEX874%')",
    "DELETE FROM roles WHERE name LIKE 'NEX874%'",
    "DELETE FROM campuses WHERE id = 'nex874-cmp'",
)


@pytest.fixture
def campus_admin(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> Iterator[dict[str, str]]:
    """Signed in as an administrator of the main campus only; ids of the others by name."""
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO campuses SELECT (jsonb_populate_record(c, jsonb_build_object('id', 'nex874-cmp', "
                "'code', 'NEX874'))).* FROM campuses c WHERE id = 'cmp-ls-main'"
            )
        )
    sign_in(client, kc)
    places = {"boss": (OWNER, WHOLE), "far": (TEACHER, OTHER), "near": (TEACHER, MAIN), "me": (ADMIN, MAIN)}
    ids = {}
    for name, (role, scope) in places.items():
        res = _invite(client, name, role, scope)
        assert res.status_code == 201, res.text
        ids[name] = res.json()["id"]
    client.post("/api/v1/auth/logout", headers=csrf(client))
    sign_in(client, kc, email="nex874.me@littlesteps.example.edu", sub="kc-nex874-me")
    yield ids
    with engine.begin() as conn:
        for statement in CLEAN_UP:
            conn.execute(text(statement))
    engine.dispose()


def _invite(client: TestClient, name: str, role: str, scope: dict[str, Any]) -> Any:
    body = {
        "legalName": "Test Person",
        "email": f"nex874.{name}@littlesteps.example.edu",
        "roleId": role,
        "scope": scope,
    }
    return client.post("/api/v1/users/invite", json=body, headers=csrf(client))


def _assign(client: TestClient, user: str, role: str, scope: dict[str, Any]) -> Any:
    body = {"userId": user, "roleId": role, "scope": scope, "effectiveFrom": "2026-06-01", "effectiveTo": None}
    return client.post("/api/v1/role-assignments", json=body, headers=csrf(client))


def _role(client: TestClient, permissions: list[str], role_id: str | None = None) -> Any:
    body = {"name": "NEX874 desk", "permissions": permissions, "allowedScopeKinds": ["institution", "campus"]}
    if role_id:
        return client.put(f"/api/v1/roles/{role_id}", json=body, headers=csrf(client))
    return client.post("/api/v1/roles", json=body, headers=csrf(client))


def _refused(res: Any) -> bool:
    return bool(res.status_code == 403 and res.json()["error"]["code"] == "forbidden")


def test_a_campus_administrator_cannot_make_anyone_more_than_themselves(
    client: TestClient, campus_admin: dict[str, str]
) -> None:
    me = campus_admin["me"]
    assert _refused(_invite(client, "puppet", OWNER, WHOLE))
    assert _refused(_invite(client, "puppet", ADMIN, WHOLE))
    assert _refused(_invite(client, "puppet", TEACHER, OTHER))
    assert _refused(_assign(client, me, OWNER, WHOLE))
    assert _refused(_assign(client, me, ADMIN, WHOLE))
    assert _refused(_assign(client, me, ADMIN, OTHER))
    # At their own campus they work as before, with every role they hold the rights of.
    assert _invite(client, "helper", ADMIN, MAIN).status_code == 201
    assert _assign(client, campus_admin["near"], ADMIN, MAIN).status_code == 201
    assert _invite(client, "parent", "role-ls-guardian", {"kind": "own", "targetId": None}).status_code == 201


def test_scope_targets_must_exist(client: TestClient, campus_admin: dict[str, str]) -> None:
    for scope in ({"kind": "class", "targetId": "nope"}, {"kind": "department", "targetId": "nope"}):
        res = _assign(client, campus_admin["near"], TEACHER, scope)
        assert res.status_code == 400 and res.json()["error"]["details"][0]["path"] == "scope.targetId"


def test_accounts_of_other_places_are_left_alone(client: TestClient, campus_admin: dict[str, str]) -> None:
    def status(name: str) -> Any:
        path = f"/api/v1/users/{campus_admin[name]}/status"
        return client.put(path, json={"status": "suspended"}, headers=csrf(client))

    assert _refused(status("boss")) and _refused(status("far"))
    assert status("near").status_code == 200
    rows = client.get("/api/v1/role-assignments", params={"pageSize": 200}).json()["items"]
    of = {a["userId"]: a["id"] for a in rows}
    for name, code in (("boss", 403), ("far", 403), ("near", 204)):
        path = f"/api/v1/role-assignments/{of[campus_admin[name]]}"
        assert client.delete(path, headers=csrf(client)).status_code == code, name


def test_a_role_cannot_be_widened_past_its_maker(
    client: TestClient, kc: FakeKeycloak, campus_admin: dict[str, str]
) -> None:
    only_owner = "m83.grant.approve"
    assert _refused(_role(client, ["m02.user.read", only_owner]))
    made = _role(client, ["m02.user.read"])
    assert made.status_code == 201, made.text
    role = made.json()["id"]
    assert _assign(client, campus_admin["me"], role, MAIN).status_code == 201
    assert _refused(_role(client, ["m02.user.read", only_owner], role))
    assert _role(client, ["m02.user.read", "m07.notification.send"], role).status_code == 200

    # Once the role is used at another campus too, only somebody who manages both may change it.
    client.post("/api/v1/auth/logout", headers=csrf(client))
    sign_in(client, kc)
    assert _assign(client, campus_admin["far"], role, OTHER).status_code == 201
    assert _role(client, ["m02.user.read", only_owner], role).status_code == 200
    client.post("/api/v1/auth/logout", headers=csrf(client))
    sign_in(client, kc, email="nex874.me@littlesteps.example.edu", sub="kc-nex874-me")
    assert _refused(_role(client, ["m02.user.read"], role))


def test_sign_in_providers_need_the_whole_institution(client: TestClient, campus_admin: dict[str, str]) -> None:
    body = {
        "institutionId": "ins-ls",
        "protocol": "oidc",
        "name": "NEX874",
        "issuerUrl": "https://login.example.com",
        "clientId": "x",
        "domains": ["littlesteps.example.edu"],
        "scimEnabled": False,
        "enabled": True,
    }
    assert _refused(client.post("/api/v1/sso-providers", json=body, headers=csrf(client)))
