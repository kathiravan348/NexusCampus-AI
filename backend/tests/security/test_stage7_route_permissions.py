"""NEX-710: no Stage 7 route answers a signed-in person without rights, whatever they send (V-1, V-7)."""

import re
from collections.abc import Iterator
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.stage7 import person, stage7_db
from tests.fake_keycloak import FakeKeycloak
from tests.routes import api_routes
from tests.security.test_no_access import _all_dependencies

__all__ = ["stage7_db"]
EMAIL = "tom.walsh@riverside.example.edu"
MODULE = re.compile(r"nexus\.modules\.m(7[3-9]|8[0-2])\.")
MINE = "SELECT a.id FROM role_assignments a JOIN users u ON u.id = a.user_id WHERE u.email = :e"
#: A learning tool opens for members of its class, not by a right (D293): a stranger's request finds nothing.
BY_MEMBERSHIP = {
    ("GET", "/api/v1/lti/launch/{connection_id}/{offering_id}", 404),
    ("GET", "/api/v1/lti/authorize", 400),
}


@pytest.fixture
def without_rights(stage7_db: Engine, client: TestClient, kc: FakeKeycloak) -> Iterator[TestClient]:
    with stage7_db.begin() as conn:
        conn.execute(text("CREATE TABLE kept_assignments AS SELECT * FROM role_assignments"))
        conn.execute(text(f"DELETE FROM role_assignments WHERE id IN ({MINE})"), {"e": EMAIL})  # noqa: S608
    try:
        person(client, kc, EMAIL)
        yield client
    finally:
        with stage7_db.begin() as conn:
            conn.execute(text("INSERT INTO role_assignments SELECT * FROM kept_assignments ON CONFLICT DO NOTHING"))
            conn.execute(text("DROP TABLE kept_assignments"))


def test_a_person_without_rights_gets_nothing(without_rights: TestClient) -> None:
    asked = 0
    answered: list[tuple[str, str, int]] = []
    for route in api_routes(without_rights.app):
        guarded = any(getattr(d.call, "__nexus_guard__", None) for d in _all_dependencies(route.dependant))
        if not guarded or not MODULE.match(route.endpoint.__module__):
            continue
        path = re.sub(r"\{\w+(:path)?\}", "nothing-1", route.path)
        for method in sorted(route.methods or ()):
            asked += 1
            body: dict[str, object] | None = {} if method in ("POST", "PUT", "PATCH") else None
            response = without_rights.request(method, path, json=body, headers={"Idempotency-Key": str(uuid4())})
            if response.status_code != 403:
                answered.append((method, route.path, response.status_code))
    assert asked > 100
    assert set(answered) == BY_MEMBERSHIP
