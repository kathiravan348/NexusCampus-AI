"""NEX-820: no route of the first school year answers a signed-in person without rights (V-1, V-7)."""

import re
from uuid import uuid4

from fastapi.testclient import TestClient

from tests.db.stage7 import stage7_db
from tests.routes import api_routes
from tests.security.test_no_access import _all_dependencies
from tests.security.test_stage7_route_permissions import without_rights

__all__ = ["stage7_db", "without_rights"]
#: The modules Stage 8 opened for daily work: setup, people, imports, teaching, fees, exams, papers, staff, year end.
MODULE = re.compile(r"nexus\.modules\.m(01|02|09|1[2-9]|2[0-3]|47|54|74|86)\.")
LOGOUT = "/api/v1/auth/logout"
#: Open without a right, one by one.
EXPECTED = {
    # Their own profile, sessions and the frame of the app: the names of the institution and how it writes dates.
    ("GET", "/api/v1/me", 200),
    ("GET", "/api/v1/tenant", 200),
    ("GET", "/api/v1/locale-settings", 200),
    ("GET", "/api/v1/people", 200),
    # Finds only themself, as the list does (proved below); an empty body has no words to look for.
    ("POST", "/api/v1/people/search", 400),
    # Names of colleagues are for staff: the ids are checked first, then the list is empty (NEX-916).
    ("GET", "/api/v1/staff-names", 400),
    ("GET", "/api/v1/sessions", 200),
    ("DELETE", "/api/v1/sessions/{session_id}", 404),
    ("POST", LOGOUT, 200),
    # Words and calendar of an institution, for every member; this one does not exist.
    ("GET", "/api/v1/institutions/{institution_id}/profile", 404),
    ("GET", "/api/v1/institutions/{institution_id}/calendars", 404),
    # Families print their own papers: the form is checked first, then whose paper it is.
    ("POST", "/api/v1/report-card-prints", 400),
    ("POST", "/api/v1/issued-document-prints", 400),
    # User directories sign in with their own key, not with a person's session.
    ("GET", "/scim/v2/Users", 401),
    ("POST", "/scim/v2/Users", 401),
    ("GET", "/scim/v2/Users/{user_id}", 401),
    ("PATCH", "/scim/v2/Users/{user_id}", 401),
    ("DELETE", "/scim/v2/Users/{user_id}", 401),
}


def test_a_person_without_rights_gets_nothing(without_rights: TestClient) -> None:
    me = without_rights.get("/api/v1/me").json()["person"]["id"]
    assert [row["id"] for row in without_rights.get("/api/v1/people").json()["items"]] == [me]
    names = without_rights.get("/api/v1/staff-names?ids=rp-ls-arjun-staff")
    assert names.status_code == 200 and names.json()["items"] == []
    found: set[str] = set()
    for words in "aeiou":  # every name in the database has one of these
        answer = without_rights.post("/api/v1/people/search", json={"search": words})
        assert answer.status_code == 200, answer.text
        found |= {row["id"] for row in answer.json()["items"]}
    assert found == {me}
    asked = 0
    answered: list[tuple[str, str, int]] = []
    # Signing out ends the session, so it is asked last: every other answer comes from a signed-in person.
    for route in sorted(api_routes(without_rights.app), key=lambda row: row.path == LOGOUT):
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
    assert asked > 200
    assert set(answered) == EXPECTED
