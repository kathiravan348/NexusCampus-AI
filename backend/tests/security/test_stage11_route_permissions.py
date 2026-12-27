"""NEX-909: no route of the modules that the route tests of Stages 6 to 10 leave out answers a signed-in person without
rights (V-1, V-7). Together these tests ask every module."""

import re
from uuid import uuid4

from fastapi.testclient import TestClient

from tests.db.stage7 import stage7_db
from tests.routes import api_routes
from tests.security.test_no_access import _all_dependencies
from tests.security.test_stage6_route_permissions import MODULES as STAGE_6
from tests.security.test_stage7_route_permissions import MODULE as STAGE_7
from tests.security.test_stage7_route_permissions import without_rights
from tests.security.test_stage8_route_permissions import MODULE as STAGE_8
from tests.security.test_stage9_route_permissions import MODULE as STAGE_9
from tests.security.test_stage10_route_permissions import MODULE as STAGE_10

__all__ = ["stage7_db", "without_rights"]
#: Open without a right, one by one.
EXPECTED = {
    # The frame of the app, for every member: colours, fonts, own words of the institution and the modules it uses.
    ("GET", "/api/v1/theme", 200),
    ("GET", "/api/v1/fonts", 200),
    ("GET", "/api/v1/texts/overrides", 200),
    ("GET", "/api/v1/texts/bundle", 400),
    ("GET", "/api/v1/entitlements", 200),
    # A stand-in for the provider; a real install does not have these two (`test_no_access.py`).
    ("POST", "/api/v1/dev/broker/tenants/{tenant_id}/access-requests", 400),
    ("POST", "/api/v1/dev/broker/tenants/{tenant_id}/access-grants/{grant_id}/credential", 400),
}


def _asked_elsewhere(module: str) -> bool:
    found = re.match(r"nexus\.modules\.m(\d\d)\.", module)
    if found is None or f"M{found[1]}" in STAGE_6:
        return True
    return any(pattern.match(module) for pattern in (STAGE_7, STAGE_8, STAGE_9, STAGE_10))


def test_a_person_without_rights_gets_nothing(without_rights: TestClient) -> None:
    modules: set[str] = set()
    answered: set[tuple[str, str, int]] = set()
    for route in api_routes(without_rights.app):
        guarded = any(getattr(d.call, "__nexus_guard__", None) for d in _all_dependencies(route.dependant))
        if not guarded or _asked_elsewhere(route.endpoint.__module__):
            continue
        modules.add(route.endpoint.__module__.split(".")[2])
        path = re.sub(r"\{\w+(:path)?\}", "nothing-1", route.path)
        for method in sorted(route.methods or ()):
            body: dict[str, object] | None = {} if method in ("POST", "PUT", "PATCH") else None
            response = without_rights.request(method, path, json=body, headers={"Idempotency-Key": str(uuid4())})
            if response.status_code != 403:
                answered.add((method, route.path, response.status_code))
    assert len(modules) > 35
    assert answered == EXPECTED
