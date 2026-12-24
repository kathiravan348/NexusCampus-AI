"""Programs, year levels, subjects and starter templates are created and changed in the app (NEX-789)."""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, column, delete, text

from nexus.core.models import Base
from tests.db.auth_fixtures import sign_in
from tests.db.m15.test_academic_structure import API, GROUP, TEACHER, csrf
from tests.db.m15.test_academic_structure import academics as academics
from tests.fake_keycloak import FakeKeycloak

PROGRAM: dict[str, Any] = {
    "institutionId": "ins-ls",
    "code": "PRI",
    "name": "Primary",
    "kind": "school_stage",
    "durationYears": 5,
    "active": True,
    "levels": [{"id": None, "code": "G1", "name": "Grade 1"}, {"id": None, "code": "G2", "name": "Grade 2"}],
    "removedLevelIds": [],
}
SUBJECT: dict[str, Any] = {
    "institutionId": "ins-ls",
    "code": "MATH",
    "name": "Mathematics",
    "kind": "core",
    "credits": 2.5,
    "active": True,
}
OWN_PROGRAMS = "SELECT id FROM programs WHERE institution_id = 'ins-ls' AND id NOT LIKE 'm15-%'"


@pytest.fixture(autouse=True)
def clean(academics: Engine) -> Iterator[None]:
    yield
    with academics.begin() as conn:
        own = conn.scalars(text(OWN_PROGRAMS)).all()
        for table in ("class_groups", "year_levels"):
            conn.execute(delete(Base.metadata.tables[table]).where(column("program_id").in_(own)))
        conn.execute(text("DELETE FROM programs WHERE id = ANY(:own)"), {"own": own})
        conn.execute(text("DELETE FROM subjects WHERE institution_id = 'ins-ls' AND id NOT LIKE 'm15-%'"))


class Structure:
    def __init__(self, client: TestClient) -> None:
        self.client = client

    def send(self, method: str, path: str, body: Any, status: int) -> Any:
        answer = self.client.request(method, API + path, json=body, headers=csrf(self.client))
        assert answer.status_code == status, answer.text
        return answer.json()

    def refuse(self, method: str, path: str, body: Any, status: int) -> str:
        return str(self.send(method, path, body, status)["error"]["details"][0]["path"])

    def remove(self, url: str) -> int:
        return self.client.delete(url, headers=csrf(self.client)).status_code

    def levels(self, program_id: str) -> list[dict[str, Any]]:
        rows = self.client.get(API + "year-levels", params={"pageSize": 200}).json()["items"]
        return sorted((row for row in rows if row["programId"] == program_id), key=lambda row: row["order"])


@pytest.fixture
def structure(client: TestClient, kc: FakeKeycloak, clean: None) -> Structure:
    sign_in(client, kc)
    return Structure(client)


def test_a_program_with_its_levels(structure: Structure, academics: Engine) -> None:
    saved = structure.send("POST", "programs", {**PROGRAM, "name": " Primary "}, 201)
    assert saved["name"] == "Primary" and saved["tenantId"] == "ten-ls" and "levels" not in saved
    assert saved in structure.client.get(API + "programs").json()["items"]
    first, second = structure.levels(saved["id"])
    assert [(row["code"], row["order"]) for row in (first, second)] == [("G1", 1), ("G2", 2)]

    # The two swap places and codes, and a new one comes between them.
    path = f"programs/{saved['id']}"
    levels = [
        {"id": second["id"], "code": "G1", "name": "Grade 1"},
        {"id": None, "code": "G1b", "name": "Bridge"},
        {"id": first["id"], "code": "g2", "name": "Grade 2"},
    ]
    changed = structure.send("PUT", path, {**PROGRAM, "code": "pri", "active": False, "levels": levels}, 200)
    assert (changed["code"], changed["active"], changed["createdAt"]) == ("pri", False, saved["createdAt"])
    now = structure.levels(saved["id"])
    assert [(row["code"], row["order"]) for row in now] == [("G1", 1), ("G1b", 2), ("g2", 3)]
    assert [now[0]["id"], now[2]["id"]] == [second["id"], first["id"]]

    # A level that a class uses stays; one that nothing uses can go.
    group = {**GROUP, "programId": saved["id"], "yearLevelId": first["id"]}
    structure.send("POST", "class-groups", group, 201)
    in_use = {**PROGRAM, "levels": levels[:1], "removedLevelIds": [row["id"] for row in now[1:]]}
    assert structure.refuse("PUT", path, in_use, 409) == "levels"
    # An outdated list that lacks a level does not remove it.
    rest = {**PROGRAM, "levels": levels[2:], "removedLevelIds": [now[0]["id"]]}
    assert structure.refuse("PUT", path, rest, 409) == "removedLevelIds"
    assert structure.levels(saved["id"]) == now
    structure.send("PUT", path, {**rest, "removedLevelIds": [row["id"] for row in now[:2]]}, 200)
    assert [row["id"] for row in structure.levels(saved["id"])] == [first["id"]]
    with academics.connect() as conn:
        audits = conn.execute(
            text("SELECT action, changes::text FROM audit_events WHERE target_id = :id ORDER BY occurred_at"),
            {"id": saved["id"]},
        ).all()
    assert [row[0] for row in audits] == ["m15.program.created"] + ["m15.program.updated"] * 2
    assert "levels" in audits[0][1] and "Primary" not in str(audits)


def test_a_subject(structure: Structure) -> None:
    saved = structure.send("POST", "subjects", SUBJECT, 201)
    assert saved["credits"] == 2.5 and saved in structure.client.get(API + "subjects").json()["items"]
    path = f"subjects/{saved['id']}"
    changed = structure.send("PUT", path, {**SUBJECT, "code": "math", "credits": None, "kind": "lab"}, 200)
    assert (changed["code"], changed["credits"], changed["kind"]) == ("math", None, "lab")
    assert structure.refuse("POST", "subjects", {**SUBJECT, "code": "Math"}, 409) == "code"
    assert structure.refuse("PUT", path, {**SUBJECT, "code": "sub"}, 409) == "code"


def test_a_template_is_saved_whole_or_not_at_all(structure: Structure) -> None:
    program = {k: v for k, v in PROGRAM.items() if k not in ("institutionId", "active", "removedLevelIds")}
    program["levels"] = [{"code": "G1", "name": "Grade 1"}, {"code": "G2", "name": "Grade 2"}]
    subject = {k: v for k, v in SUBJECT.items() if k not in ("institutionId", "active")}
    body = {"institutionId": "ins-ls", "programs": [program], "subjects": [subject, {**subject, "code": "ENG"}]}
    counts = {route: structure.client.get(API + route).json()["total"] for route in ("programs", "subjects")}
    taken = {**body, "subjects": [subject, {**subject, "code": "sub"}]}
    assert structure.refuse("POST", "academic-structure", taken, 409) == "subjects.1.code"
    assert counts == {route: structure.client.get(API + route).json()["total"] for route in counts}

    saved = structure.send("POST", "academic-structure", body, 201)
    assert [row["code"] for row in saved["subjects"]] == ["MATH", "ENG"] and saved["programs"][0]["active"] is True
    assert [row["order"] for row in structure.levels(saved["programs"][0]["id"])] == [1, 2]
    assert structure.refuse("POST", "academic-structure", body, 409) == "programs.0.code"


def test_refused_bodies(structure: Structure) -> None:
    level = {"id": None, "code": "G1", "name": "Grade 1"}
    empty = {"institutionId": "ins-ls", "programs": [], "subjects": []}
    for method, path, body, where in (
        ("POST", "programs", {**PROGRAM, "code": "_x"}, "code"),
        ("POST", "programs", {**PROGRAM, "durationYears": 11}, "durationYears"),
        ("POST", "programs", {**PROGRAM, "levels": [level, {**level, "code": "g1"}]}, "levels.1.code"),
        ("POST", "programs", {**PROGRAM, "levels": [{**level, "order": 4}]}, "levels.0"),
        ("POST", "programs", {**PROGRAM, "levels": [{**level, "id": "m15-ls-level"}]}, "levels.0.id"),
        ("POST", "programs", {**PROGRAM, "institutionId": "ins-rv"}, "institutionId"),
        ("PUT", "programs/m15-ls", {**PROGRAM, "institutionId": "ins-rv"}, "institutionId"),
        ("POST", "subjects", {**SUBJECT, "credits": 1.25}, "credits"),
        ("POST", "subjects", {**SUBJECT, "active": "yes"}, "active"),
        ("POST", "academic-structure", empty, "programs"),
        ("POST", "academic-structure", {**empty, "programs": None}, "programs"),
    ):
        assert structure.refuse(method, path, body, 400) == where
    assert structure.refuse("POST", "programs", {**PROGRAM, "code": "a"}, 409) == "code"


def test_other_tenants_and_readers(structure: Structure, kc: FakeKeycloak) -> None:
    structure.send("PUT", "programs/m15-rv", PROGRAM, 404)
    structure.send("PUT", "subjects/m15-rv-sub", SUBJECT, 404)
    sign_in(structure.client, kc, **TEACHER)
    for method, path in (
        ("POST", "programs"),
        ("PUT", "programs/m15-ls"),
        ("POST", "subjects"),
        ("PUT", "subjects/m15-ls-sub"),
        ("POST", "academic-structure"),
    ):
        structure.send(method, path, {}, 403)
