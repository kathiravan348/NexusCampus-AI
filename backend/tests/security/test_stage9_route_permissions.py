"""NEX-850: no route of the connected campus answers a signed-in person without rights (V-1, V-7)."""

import re
from typing import get_args
from uuid import uuid4

from fastapi.testclient import TestClient

from nexus.modules.m52.pickup import Desk
from tests.db.stage7 import stage7_db
from tests.routes import api_routes
from tests.security.test_no_access import _all_dependencies
from tests.security.test_stage7_route_permissions import without_rights

__all__ = ["stage7_db", "without_rights"]
#: The modules of Stage 9: attendance, families, transport, gate, events, sports, trips, connectors, devices.
MODULE = re.compile(r"nexus\.modules\.m(17|25|52|60|64|65|66|75|80|85)\.")
#: Open without a right, one by one.
EXPECTED = {
    # The path names no known desk, so it is refused before the right; the real desks are asked below.
    ("GET", "/api/v1/bus-pickups/{desk}", 400),
    ("POST", "/api/v1/bus-pickups/{desk}", 400),
    # Learning tools: the signed request is checked first, then the place of the person in the course.
    ("GET", "/api/v1/lti/authorize", 400),
    ("GET", "/api/v1/lti/launch/{connection_id}/{offering_id}", 404),
}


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
    assert asked > 250
    assert set(answered) == EXPECTED


def test_every_pickup_desk_needs_its_right(without_rights: TestClient) -> None:
    choice = {"tripId": "trip-1", "learnerId": "learner-1"}
    for desk in get_args(Desk):
        path = f"/api/v1/bus-pickups/{desk}"
        assert without_rights.get(path).status_code == 403, desk
        answer = without_rights.post(path, json=choice, headers={"Idempotency-Key": str(uuid4())})
        assert answer.status_code == 403, desk
