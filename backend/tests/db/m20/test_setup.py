"""Grading schemes, assessments, their steps and the effect of weights (NEX-810)."""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m18.test_setup import Api
from tests.db.m20.test_gradebook import BANDS, MARK, TEACHER, csrf, guardian
from tests.db.m20.test_gradebook import gradebook as gradebook
from tests.db.m20.test_gradebook import m13_vault as m13_vault
from tests.fake_keycloak import FakeKeycloak

SCHEME: dict[str, Any] = {"institutionId": "ins-ls", "name": "Two grades", "kind": "letter", "bands": BANDS}
PAPER: dict[str, Any] = {
    "subjectOfferingId": "m20-off",
    "name": "Unit 1",
    "kind": "test",
    "maxMarks": 20,
    "weightPercent": 40,
    "rubricId": None,
    "dueOn": "2026-07-01",
}
HEAD = "DELETE FROM role_permissions WHERE tenant_id = 'ten-ls' AND permission_code = 'm15.structure.manage' "


@pytest.fixture
def book(gradebook: Engine) -> Iterator[Engine]:
    """The class without the assessments of the other tests."""
    with gradebook.begin() as conn:
        conn.execute(text("DELETE FROM mark_entries WHERE assessment_id LIKE 'm20-%'"))
        conn.execute(text("DELETE FROM assessments WHERE subject_offering_id = 'm20-off'"))
    try:
        yield gradebook
    finally:
        with gradebook.begin() as conn:
            ours = "(SELECT id FROM assessments WHERE subject_offering_id = 'm20-off')"
            conn.execute(text(f"DELETE FROM mark_entries WHERE assessment_id IN {ours}"))  # noqa: S608
            conn.execute(text("DELETE FROM assessments WHERE subject_offering_id = 'm20-off'"))
            conn.execute(text("DELETE FROM grading_schemes WHERE name IN ('Two grades', 'Renamed')"))


def test_schemes(client: TestClient, kc: FakeKeycloak, book: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    made = api("POST", "grading-schemes", SCHEME, 201)
    assert made["bands"] == BANDS
    path = f"grading-schemes/{made['id']}"
    assert api.refused("POST", "grading-schemes", {**SCHEME, "name": "two GRADES"}, 409) == "name"
    assert api("PUT", path, {**SCHEME, "name": "Renamed"}, 200)["name"] == "Renamed"
    gap = [BANDS[0], {**BANDS[1], "minPercent": 60}]
    assert api.refused("PUT", path, {**SCHEME, "bands": gap}, 400) == "bands"
    twice = [BANDS[0], {**BANDS[1], "code": "b"}]
    assert api.refused("PUT", path, {**SCHEME, "bands": twice}, 400) == "bands.1.code"
    assert api.refused("POST", "grading-schemes", {**SCHEME, "institutionId": "ins-rv"}, 400) == "institutionId"
    api("PUT", "grading-schemes/unknown", SCHEME, 404)
    sign_in(client, kc, **TEACHER)
    api("POST", "grading-schemes", {}, 403)  # before the body is read


def test_assessment_and_steps(client: TestClient, kc: FakeKeycloak, book: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    api = Api(client)
    row = api("POST", "assessments", PAPER, 201)
    assert (row["status"], row["maxMarks"], row["weightPercent"]) == ("draft", 20, 40)
    path = f"assessments/{row['id']}"
    assert api.refused("POST", "assessments", {**PAPER, "name": "UNIT 1"}, 409) == "name"
    assert api.refused("POST", "assessments", {**PAPER, "name": "X", "rubricId": "none"}, 400) == "rubricId"
    assert api.refused("POST", "assessments", {**PAPER, "weightPercent": 1.234}, 400) == "weightPercent"
    api("POST", "assessments", {**PAPER, "subjectOfferingId": "unknown"}, 404)
    assert api.refused("POST", f"{path}/status", {"status": "published"}, 409) == "status"
    api("POST", f"{path}/status", {"status": "open"}, 200)

    def mark(learner: str, **change: Any) -> int:
        body = {**MARK, "marks": 15, **change}
        return client.put(f"/api/v1/{path}/marks/{learner}", json=body, headers=csrf(client)).status_code

    assert mark("m20-a") == 200
    assert api.refused("POST", f"{path}/status", {"status": "draft"}, 409) == "marks"
    for change, wrong in (({"maxMarks": 14.5}, "maxMarks"), ({"weightPercent": 41}, "weightPercent")):
        assert api.refused("PUT", path, {**PAPER, **change}, 409) == wrong
    assert api.refused("PUT", path, {**PAPER, "rubricId": "m20-rub"}, 409) == "rubricId"
    assert api("PUT", path, {**PAPER, "maxMarks": 15, "name": "Unit one"}, 200)["name"] == "Unit one"
    api("POST", f"{path}/status", {"status": "marking"}, 200)
    api("POST", f"{path}/status", {"status": "moderated"}, 403)  # a teacher

    sign_in(client, kc)
    assert api.refused("POST", f"{path}/status", {"status": "moderated"}, 409) == "marks"
    assert mark("m20-b", marks=None, absent=True) == 200
    api("POST", f"{path}/status", {"status": "moderated"}, 200)
    assert mark("m20-a") == 409
    assert api.refused("PUT", path, PAPER, 409) == "status"
    api("POST", f"{path}/status", {"status": "published"}, 200)
    sign_in(client, kc, **TEACHER)
    api("POST", f"{path}/status", {"status": "moderated"}, 403)
    guardian(client, kc, book)
    api("POST", "assessments", PAPER, 403)


def test_marks_need_the_place(client: TestClient, kc: FakeKeycloak, book: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    api = Api(client)
    path = f"assessments/{api('POST', 'assessments', PAPER, 201)['id']}"
    api("POST", f"{path}/status", {"status": "open"}, 200)
    with book.begin() as conn:
        user = conn.scalar(text("SELECT id FROM users WHERE lower(email) = :e"), {"e": TEACHER["email"]})
        old = conn.execute(
            text("SELECT id, scope_kind, scope_target_id FROM role_assignments WHERE user_id = :u"), {"u": user}
        ).all()
        conn.execute(
            text("UPDATE role_assignments SET scope_kind = 'campus', scope_target_id = 'elsewhere' WHERE user_id = :u"),
            {"u": user},
        )
    try:
        api("PUT", path, PAPER, 404)
        res = client.put(f"/api/v1/{path}/marks/m20-a", json={**MARK, "marks": 1}, headers=csrf(client))
        assert res.status_code == 404
    finally:
        with book.begin() as conn:
            for row in old:
                conn.execute(
                    text("UPDATE role_assignments SET scope_kind = :k, scope_target_id = :t WHERE id = :i"),
                    {"k": row.scope_kind, "t": row.scope_target_id, "i": row.id},
                )


def test_weights(client: TestClient, kc: FakeKeycloak, book: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    papers = {"one": ("2026-07-01", 50), "two": ("2026-08-01", 50), "early": ("2025-12-01", 50), "draft": (None, 50)}
    ids = {}
    for name, (due, weight) in papers.items():
        ids[name] = api(
            "POST", "assessments", {**PAPER, "name": name, "dueOn": due, "weightPercent": weight, "maxMarks": 30}, 201
        )["id"]
        if name != "draft":
            api("POST", f"assessments/{ids[name]}/status", {"status": "open"}, 200)

    def mark(name: str, learner: str, marks: float | None) -> None:
        body = {**MARK, "marks": marks, "absent": marks is None}
        res = client.put(f"/api/v1/assessments/{ids[name]}/marks/{learner}", json=body, headers=csrf(client))
        assert res.status_code == 200, res.text

    mark("one", "m20-a", 20)  # 66.67 %
    mark("two", "m20-a", 0)  # a zero counts
    mark("one", "m20-b", None)  # an absence counts as 0; two is unmarked
    path = "subject-offerings/m20-off/weights"

    def body(**weights: float) -> dict[str, Any]:
        listed = [
            {"assessmentId": key, "weightPercent": weights.get(name, papers[name][1])} for name, key in ids.items()
        ]
        return {"gradingSchemeId": "m20-gs", "weights": listed}

    seen = api("POST", f"{path}/preview", body(one=80, two=20), 200)
    b, a = seen["rows"]  # roll numbers 2 and 10
    assert (a["learnerId"], b["learnerId"], seen["changed"]) == ("m20-a", "m20-b", 1)
    assert a["before"] == {"percent": 33.33, "grade": "B", "incomplete": False}
    assert a["after"] == {"percent": 53.33, "grade": "A", "incomplete": False}
    assert b["before"] == b["after"] == {"percent": 0, "grade": "B", "incomplete": True}

    missing = {**body(), "weights": body()["weights"][:2]}
    assert api.refused("POST", f"{path}/preview", missing, 400) == "weights"
    twice = {**body(), "weights": body()["weights"][:1] * 2}
    assert api.refused("POST", f"{path}/preview", twice, 400) == "weights"
    assert api.refused("POST", f"{path}/preview", {**body(), "gradingSchemeId": "none"}, 400) == "gradingSchemeId"
    assert api.refused("POST", path, {**body(one=80, two=20), "changed": 0}, 409) == "changed"
    api("POST", path, {**body(one=80, two=20), "changed": 1}, 200)
    nothing = api("POST", f"{path}/preview", body(one=0, two=0, early=0), 200)["rows"][1]["after"]
    assert nothing == {"percent": None, "grade": None, "incomplete": False}

    with book.begin() as conn:
        conn.execute(text("UPDATE assessments SET status = 'published' WHERE id = :i"), {"i": ids["one"]})
    sign_in(client, kc, **TEACHER)
    api("POST", f"{path}/preview", body(one=80, two=30), 200)
    api("POST", f"{path}/preview", body(one=70, two=20), 403)
