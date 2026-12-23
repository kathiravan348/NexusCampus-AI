"""OneRoster 1.2 (D293): an API client reads who is in which class, and nothing its rights do not cover."""

from fastapi.testclient import TestClient
from sqlalchemy import Engine

from nexus.modules.m75.oneroster import ONEROSTER_RIGHTS, ONEROSTER_SCOPES
from tests.db.stage7 import API, owner
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.riverside_class import classes as classes
from tests.db.stage7.test_m75_public_api import Counting, add_client, bearer, sign_in
from tests.db.stage7.test_m75_public_api import app as app
from tests.db.stage7.test_m75_public_api import limits as limits
from tests.fake_keycloak import FakeKeycloak

PATH = f"{API}ims/oneroster/rostering/v1p2/"


def test_a_roster_reads_as_one_whole(client: TestClient, stage7_db: Engine, classes: None, limits: Counting) -> None:
    name = add_client(stage7_db, sorted(ONEROSTER_RIGHTS))
    answer = sign_in(client, name, scope=ONEROSTER_SCOPES[0])
    assert ONEROSTER_SCOPES[0] in answer.json()["scope"].split()
    head = bearer(answer)
    found = {}
    for kind in ("orgs", "academicSessions", "courses", "classes", "users", "enrollments"):
        page = client.get(PATH + kind, headers=head)
        assert page.status_code == 200, page.text
        found[kind] = {row["sourcedId"]: row for row in page.json()[kind]}
        assert page.headers["x-total-count"] == str(len(found[kind])) != "0"
        first = min(found[kind])
        one = client.get(f"{PATH}{kind}/{first}", headers=head)
        assert next(iter(one.json().values())) == found[kind][first]
        assert client.get(f"{PATH}{kind}/none", headers=head).status_code == 404

    for row in found["classes"].values():
        assert row["course"]["sourcedId"] in found["courses"] and row["school"]["sourcedId"] in found["orgs"]
        assert row["terms"][0]["sourcedId"] in found["academicSessions"]
    for row in found["enrollments"].values():
        assert row["user"]["sourcedId"] in found["users"] and row["class"]["sourcedId"] in found["classes"]
        kind = found["users"][row["user"]["sourcedId"]]["roles"][0]["role"]
        assert kind == row["role"]

    oliver = found["users"]["per-rv-oliver"]
    assert (oliver["givenName"], oliver["familyName"]) == ("Oliver", "Bennett")
    assert "email" not in oliver and "dateOfBirth" not in str(oliver)  # a minor's address is restricted
    assert found["users"]["per-rv-tom"]["email"] == "tom.walsh@riverside.example.edu"
    assert "per-rv-grace" not in found["users"]  # a guardian is not on a roster
    assert not any(key.startswith("per-nb") for key in found["users"])
    students = client.get(f"{PATH}students", headers=head).json()["users"]
    teachers = client.get(f"{PATH}teachers", headers=head).json()["users"]
    assert {u["sourcedId"] for u in [*students, *teachers]} == set(found["users"])


def test_pages_and_filters(client: TestClient, stage7_db: Engine, classes: None, limits: Counting) -> None:
    head = bearer(sign_in(client, add_client(stage7_db, sorted(ONEROSTER_RIGHTS))))
    every = [row["sourcedId"] for row in client.get(f"{PATH}classes", headers=head).json()["classes"]]
    got, address = [], f"{PATH}classes?limit=1"
    while address:
        page = client.get(address, headers=head)
        got += [row["sourcedId"] for row in page.json()["classes"]]
        address = page.headers.get("link", "").removesuffix('>; rel="next"').removeprefix("<")
    assert got == every == sorted(every) and len(every) == 2

    def ask(wanted: str) -> tuple[int, int]:
        page = client.get(f"{PATH}classes", params={"filter": wanted}, headers=head)
        return page.status_code, len(page.json().get("classes", []))

    assert ask(f"sourcedId='{every[0]}'") == (200, 1)
    assert ask("dateLastModified>'2000-01-01'") == (200, len(every))
    assert ask("dateLastModified>'2100-01-01T00:00:00Z'") == (200, 0)
    for wrong in ("title='x'", "sourcedId='x' OR 1=1", "dateLastModified>'soon'", "sourcedId"):
        assert ask(wrong)[0] == 400, wrong
    assert client.get(f"{PATH}classes?limit=0", headers=head).status_code in (400, 422)


def test_rights_decide_and_people_have_their_own_screens(
    client: TestClient, kc: FakeKeycloak, stage7_db: Engine, limits: Counting
) -> None:
    client_id = add_client(stage7_db, ["m15.structure.read"])
    assert sign_in(client, client_id, scope=ONEROSTER_SCOPES[0]).json() == {"error": "invalid_scope"}
    head = bearer(sign_in(client, client_id))
    assert client.get(f"{PATH}classes", headers=head).status_code == 200
    for closed in ("users", "enrollments", "orgs"):
        assert client.get(PATH + closed, headers=head).status_code == 403, closed
    assert client.get(f"{PATH}classes").status_code == 401
    owner(client, kc)
    assert client.get(f"{PATH}classes").status_code == 403
