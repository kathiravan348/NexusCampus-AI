"""Live handover, replay and access checks."""

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m60 import API, GUARDIAN, MANAGER
from tests.db.m60.test_visitor_writes import _post
from tests.db.m60.test_visitors import visitors_db as visitors_db
from tests.fake_keycloak import FakeKeycloak


@pytest.fixture(autouse=True)
def cleanup_pickup(visitors_db: dict[str, Any]) -> Iterator[None]:
    yield
    with visitors_db["engine"].begin() as conn:
        conn.execute(text("ALTER TABLE gate_pickups DISABLE TRIGGER gate_pickups_append_only"))
        conn.execute(text("DELETE FROM gate_pickups WHERE learner_id=:id"), {"id": visitors_db["ids_a"]["learner"]})
        conn.execute(text("ALTER TABLE gate_pickups ENABLE TRIGGER gate_pickups_append_only"))
        conn.execute(text("DELETE FROM guardian_relationships WHERE id='gate-test'"))


def test_gate_pickup(client: TestClient, kc: FakeKeycloak, visitors_db: dict[str, Any]) -> None:
    path = "gate-pickups"
    sign_in(client, kc, **GUARDIAN)
    assert client.get(API + path).status_code == 403
    sign_in(client, kc, **MANAGER)
    learner = visitors_db["ids_a"]["learner"]
    engine = visitors_db["engine"]

    def current() -> dict[str, Any]:
        response = client.get(API + path)
        assert response.status_code == 200, response.text
        return next(r for r in response.json()["items"] if r["learnerId"] == learner)

    with engine.begin() as conn:
        conn.execute(
            text("""
            INSERT INTO guardian_relationships(id,tenant_id,guardian_person_id,learner_person_id,kind,
            parental_responsibility,lives_with_learner,contact_priority,pickup_right,effective_from)
            SELECT 'gate-test',l.tenant_id,u.person_id,l.person_id,'parent',true,true,1,'allowed','2000-01-01'
            FROM learners l JOIN users u ON u.tenant_id=l.tenant_id AND u.email=:email WHERE l.id=:id
            ON CONFLICT DO NOTHING"""),
            {"email": GUARDIAN["email"], "id": learner},
        )
    row = current()
    assert not row["guardians"]
    if not row["dismissal"]:
        assert not row["overdue"]
    attempt = dict(learnerId=learner, day=row["day"], deviceId="desk-a", clientId=str(uuid4()))
    for _ in range(2):
        assert not _post(client, path + "/attempt", attempt, 200).json()["released"]
    _post(client, path + "/attempt", {**attempt, "deviceId": "desk-b"}, 409)
    _post(client, path + "/attempt", {**attempt, "learnerId": visitors_db["ids_b"]["learner"]}, 404)
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM gate_restrictions WHERE learner_id=:id"), {"id": learner})
    row = current()
    release = {
        **attempt,
        "clientId": str(uuid4()),
        "guardianId": row["guardians"][0]["id"],
        "identityConfirmed": True,
        "dismissal": row["dismissal"],
    }
    _post(client, path + "/attempt", release, 422)
    _post(client, path + "/release", {**release, "identityConfirmed": False}, 409)
    _post(client, path + "/release", {**release, "guardianId": "unknown"}, 409)
    _post(client, path + "/release", {**release, "day": "2001-01-01"}, 409)
    _post(client, path + "/release", {**release, "dismissal": "stale"}, 409)
    with engine.begin() as conn:
        conn.execute(text("UPDATE guardian_relationships SET pickup_right='not_allowed' WHERE id='gate-test'"))
    _post(client, path + "/release", release, 409)
    with engine.begin() as conn:
        conn.execute(text("UPDATE guardian_relationships SET pickup_right='allowed' WHERE id='gate-test'"))

    def submit(device: str) -> int:
        return client.post(
            API + path + "/release",
            json={**release, "deviceId": device, "clientId": str(uuid4())},
            headers={CSRF_HEADER: client.cookies[CSRF_COOKIE], "Idempotency-Key": str(uuid4())},
        ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(submit, ["desk-a", "desk-b"])) == [200, 409]
    _post(client, path + "/release", {**release, "deviceId": "desk-b", "clientId": str(uuid4())}, 409)
    assert current()["collected"] and not current()["guardians"]
    assert _post(client, path + "/attempt", attempt, 200).json()["collected"]
