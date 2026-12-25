"""Blank mark sheets, marksheets and class result sheets (NEX-811)."""

from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m18.test_setup import Api
from tests.db.m20.test_gradebook import MARK, REMARK, TEACHER, csrf, guardian
from tests.db.m20.test_gradebook import gradebook as gradebook
from tests.db.m20.test_gradebook import m13_vault as m13_vault
from tests.db.m20.test_setup import PAPER
from tests.db.m20.test_setup import book as book
from tests.fake_keycloak import FakeKeycloak

BASE: dict[str, Any] = {
    "kind": "result",
    "output": "print",
    "classGroupId": "m20-cg",
    "assessmentId": None,
    "subjectOfferingId": None,
    "gradingSchemeId": "m20-gs",
}


def test_papers(client: TestClient, kc: FakeKeycloak, book: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    assert api("POST", "gradebook-papers", BASE, 200)["subjects"] == []
    ids = {}
    for name, due in (("early", "2025-12-01"), ("one", "2026-07-01"), ("two", "2026-08-01"), ("draft", None)):
        body = {**PAPER, "name": name, "dueOn": due, "maxMarks": 30, "weightPercent": 50}
        ids[name] = api("POST", "assessments", body, 201)["id"]
        if name != "draft":
            api("POST", f"assessments/{ids[name]}/status", {"status": "open"}, 200)
    for name, learner, marks in (("one", "m20-a", 20), ("two", "m20-a", 0), ("one", "m20-b", None)):
        body = {**MARK, "marks": marks, "absent": marks is None}
        res = client.put(f"/api/v1/assessments/{ids[name]}/marks/{learner}", json=body, headers=csrf(client))
        assert res.status_code == 200, res.text

    blank_in = {**BASE, "kind": "blank", "assessmentId": ids["draft"], "gradingSchemeId": None}
    blank = api("POST", "gradebook-papers", blank_in, 200)
    assert [row["name"] for row in blank["assessments"]] == ["draft"]
    assert [(row["rollNumber"], row["cells"], row["results"]) for row in blank["rows"]] == [
        ("2", [], []),
        ("10", [], []),
    ]

    marks_in = {**BASE, "kind": "marks", "subjectOfferingId": "m20-off", "output": "xlsx"}
    sheet = api("POST", "gradebook-papers", marks_in, 200)
    assert [row["name"] for row in sheet["assessments"]] == ["early", "one", "two"]
    assert sheet["openAssessments"] == 3
    b, a = sheet["rows"]
    assert [(c["state"], c["marks"]) for c in a["cells"]] == [("not_enrolled", None), ("marked", 20), ("marked", 0)]
    assert [c["state"] for c in b["cells"]] == ["not_enrolled", "absent", "unmarked"]
    assert a["results"] == [{"percent": 33.33, "grade": "B", "incomplete": False}]
    assert b["results"] == [{"percent": 0, "grade": "B", "incomplete": True}]
    assert a["name"] and a["learnerNumber"] == "m20-a"

    result = api("POST", "gradebook-papers", BASE, 200)
    assert result["assessments"] == [] and [s["name"] for s in result["subjects"]] == ["Subject"]
    assert [row["results"] for row in result["rows"]] == [b["results"], a["results"]]
    assert REMARK not in str(sheet) and MARK["remark"] not in str(sheet)
    with book.connect() as conn:
        seen = conn.execute(
            text("SELECT action, target_id FROM audit_events WHERE action LIKE 'm20.gradebookPaper.%' ORDER BY action")
        ).all()
    assert ("m20.gradebookPaper.exported", "m20-cg") in seen and ("m20.gradebookPaper.printed", "m20-cg") in seen

    for wrong in (
        {**BASE, "assessmentId": ids["one"]},
        {**marks_in, "subjectOfferingId": None},
        {**blank_in, "gradingSchemeId": "m20-gs"},
    ):
        api("POST", "gradebook-papers", wrong, 400)
    assert api.refused("POST", "gradebook-papers", {**BASE, "gradingSchemeId": "none"}, 400) == "gradingSchemeId"
    for unknown in (
        {**BASE, "classGroupId": "none"},
        {**marks_in, "subjectOfferingId": "none"},
        {**blank_in, "assessmentId": "none"},
    ):
        api("POST", "gradebook-papers", unknown, 404)


def test_place_and_rights(client: TestClient, kc: FakeKeycloak, book: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    api = Api(client)
    api("POST", "gradebook-papers", BASE, 200)
    with book.begin() as conn:
        campus = conn.scalar(text("SELECT campus_id FROM class_groups WHERE id = 'm20-cg'"))
        conn.execute(text("UPDATE class_groups SET campus_id = NULL WHERE id = 'm20-cg'"))
    try:
        api("POST", "gradebook-papers", BASE, 404)  # the whole institution is not the teacher's place
    finally:
        with book.begin() as conn:
            conn.execute(text("UPDATE class_groups SET campus_id = :c WHERE id = 'm20-cg'"), {"c": campus})
    guardian(client, kc, book)
    api("POST", "gradebook-papers", BASE, 403)
