"""NEX-871, NEX-873: no route of the dashboards, reports, learner leave and cameras answers a signed-in person without
rights (V-1, V-7)."""

import re
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient

from tests.db.stage7 import stage7_db
from tests.routes import api_routes
from tests.security.test_no_access import _all_dependencies
from tests.security.test_stage7_route_permissions import without_rights

__all__ = ["stage7_db", "without_rights"]
#: The modules of Stage 10: attendance (leave), home pages, reports, cameras.
MODULE = re.compile(r"nexus\.modules\.m(17|25|26|27|28|74|92)\.")
#: Open without a right, one by one: the person's own home page and own cameras, which are empty here (see below).
EXPECTED = {
    ("GET", "/api/v1/me/home", 200),
    ("GET", "/api/v1/me/attention", 200),
    ("GET", "/api/v1/me/figures", 200),
    ("GET", "/api/v1/me/numbers", 200),
    ("PUT", "/api/v1/me/numbers", 400),
    ("GET", "/api/v1/me/children", 200),
    ("GET", "/api/v1/camera-notice", 200),
    ("GET", "/api/v1/camera-access", 200),
    # The path names no module; the real ones are asked below.
    ("GET", "/api/v1/module-figures/{module_id}", 400),
    # A view needs a choice by name; a view of somebody else does not exist.
    ("POST", "/api/v1/camera-viewings", 422),
    ("POST", "/api/v1/camera-viewings/{row_id}/connect", 422),
    ("POST", "/api/v1/camera-viewings/{row_id}/seen", 404),
    ("POST", "/api/v1/camera-viewings/{row_id}/close", 404),
}


def test_a_person_without_rights_gets_nothing(without_rights: TestClient) -> None:
    asked = 0
    answered: set[tuple[str, str, int]] = set()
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
                answered.add((method, route.path, response.status_code))
    assert asked > 70
    assert answered == EXPECTED


def test_the_open_routes_say_nothing(without_rights: TestClient) -> None:
    def ask(path: str) -> dict[str, Any]:
        response = without_rights.get(f"/api/v1/{path}")
        assert response.status_code == 200, response.text
        answer: dict[str, Any] = response.json()
        return answer

    home = ask("me/home")
    assert home["learnerIds"] == [] and {card["count"] for card in home["cards"]} <= {0}
    assert ask("me/attention")["entries"] == [] and ask("me/figures")["homes"] == []
    assert ask("me/numbers")["choices"] == [] and ask("me/children")["children"] == []
    assert ask("camera-notice") == {"campuses": []}
    assert ask("camera-access") == {"ready": False, "choices": []}
    key = {"Idempotency-Key": str(uuid4())}
    watching = without_rights.post("/api/v1/camera-viewings", json={"cameraId": "cam-1"}, headers=key)
    assert watching.status_code == 403


def test_no_module_shows_its_figures(without_rights: TestClient) -> None:
    for number in range(1, 93):
        response = without_rights.get(f"/api/v1/module-figures/M{number:02}")
        assert response.status_code in (403, 404) or response.json()["figures"] == [], (number, response.text)
