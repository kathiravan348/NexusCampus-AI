"""Making, replacing, remarking and printing report cards (NEX-813)."""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m18.test_setup import Api
from tests.db.m20.test_gradebook import MARK, TEACHER, csrf, guardian
from tests.db.m20.test_gradebook import gradebook as gradebook
from tests.db.m20.test_gradebook import m13_vault as m13_vault
from tests.db.m20.test_setup import PAPER
from tests.db.m20.test_setup import book as book
from tests.fake_keycloak import FakeKeycloak

INPUT: dict[str, Any] = {"classGroupId": "m20-cg", "periodId": "per-ls-t1", "gradingSchemeId": "m20-gs"}
WORDS = "Reads with real joy"


@pytest.fixture
def cards(book: Engine) -> Iterator[Engine]:
    def clean() -> None:
        with book.begin() as conn:
            conn.execute(text("UPDATE report_cards SET replaces_id = NULL WHERE class_group_id = 'm20-cg'"))
            conn.execute(text("DELETE FROM report_cards WHERE class_group_id = 'm20-cg'"))

    clean()
    try:
        yield book
    finally:
        clean()


def set_mark(engine: Engine, assessment: str, learner: str, marks: float) -> None:
    with engine.begin() as conn:
        conn.execute(
            text("UPDATE mark_entries SET marks = :m WHERE assessment_id = :a AND learner_id = :l"),
            {"m": marks, "a": assessment, "l": learner},
        )


def test_make_replace_and_print(client: TestClient, kc: FakeKeycloak, cards: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    assert {row["state"] for row in api("POST", "report-cards/check", INPUT, 200)["rows"]} == {"waiting"}
    test = api("POST", "assessments", PAPER, 201)["id"]
    later = api("POST", "assessments", {**PAPER, "name": "Later", "dueOn": "2026-11-01"}, 201)["id"]
    for assessment in (test, later):
        api("POST", f"assessments/{assessment}/status", {"status": "open"}, 200)
    url = f"/api/v1/assessments/{test}/marks/"
    assert client.put(url + "m20-a", json={**MARK, "marks": 15}, headers=csrf(client)).status_code == 200
    make = {**INPUT, "learnerIds": ["m20-a"]}
    seen = api("POST", "report-cards/check", INPUT, 200)
    assert seen["openAssessments"] == 1  # the later one is not in this term
    assert {row["learnerId"]: row["state"] for row in seen["rows"]} == {"m20-a": "new", "m20-b": "waiting"}
    assert api.refused("POST", "report-cards/make", make, 409) == "openAssessments"
    with cards.begin() as conn:
        conn.execute(text("UPDATE assessments SET status = 'published' WHERE id = :a"), {"a": test})
    assert api.refused("POST", "report-cards/make", {**make, "learnerIds": ["m20-b"]}, 409) == "learnerIds"
    assert api.refused("POST", "report-cards/check", {**INPUT, "periodId": "none"}, 400) == "periodId"
    assert api.refused("POST", "report-cards/check", {**INPUT, "gradingSchemeId": "none"}, 400) == "gradingSchemeId"
    api("POST", "report-cards/check", {**INPUT, "classGroupId": "none"}, 404)
    assert api("POST", "report-cards/make", make, 200) == {"made": 1}
    assert api.refused("POST", "report-cards/make", make, 409) == "learnerIds"  # nothing changed

    def mine() -> list[dict[str, Any]]:
        rows = client.get("/api/v1/report-cards", params={"learnerId": "m20-a"}).json()["items"]
        return [row for row in reversed(rows) if row["classGroupId"] == "m20-cg"]

    (card,) = mine()
    (line,) = card["lines"]
    assert (card["status"], card["periodId"], line["marksPercent"], line["remark"]) == ("draft", "per-ls-t1", 75, None)

    remarks = {"lines": [{"subjectId": line["subjectId"], "remark": WORDS}], "overallRemark": " Well done "}
    path = f"report-cards/{card['id']}"
    assert api("PUT", f"{path}/remarks", remarks, 200)["overallRemark"] == "Well done"
    wrong = {**remarks, "lines": [{"subjectId": "none", "remark": "x"}]}
    assert api.refused("PUT", f"{path}/remarks", wrong, 400) == "lines"
    with cards.connect() as conn:
        stored = conn.scalar(text("SELECT line_remarks FROM report_cards WHERE id = :i"), {"i": card["id"]})
    assert stored.startswith("v1:") and WORDS not in stored

    def move(card_id: str, status: str, code: int = 200) -> None:
        api("POST", "report-cards/status", {"cardIds": [card_id], "status": status}, code)

    prints = {"output": "print", "cardIds": [card["id"]], "learnerId": None}
    assert api.refused("POST", "report-card-prints", prints, 409) == "cardIds"  # a draft
    move(card["id"], "published", 409)
    move(card["id"], "approved")
    assert api.refused("PUT", f"{path}/remarks", remarks, 409) == "status"
    move(card["id"], "draft")
    move(card["id"], "approved")
    move(card["id"], "published")

    # A changed mark: a new draft with the remarks; publishing it supersedes the first card.
    set_mark(cards, test, "m20-a", 5)
    row = next(r for r in api("POST", "report-cards/check", INPUT, 200)["rows"] if r["learnerId"] == "m20-a")
    assert row["state"] == "replace"
    (change,) = row["changes"]
    assert (change["before"]["marksPercent"], change["after"]["marksPercent"]) == (75, 25)
    api("POST", "report-cards/make", make, 200)
    old, new = mine()
    assert (old["status"], new["status"], new["replacesId"]) == ("published", "draft", old["id"])
    assert (new["lines"][0]["remark"], new["overallRemark"]) == (WORDS, "Well done")
    move(new["id"], "approved")
    set_mark(cards, test, "m20-a", 10)
    api("POST", "report-cards/make", make, 200)  # an approved card with new marks is a draft again
    assert [(r["status"], r["lines"][0]["marksPercent"]) for r in mine()] == [("published", 75), ("draft", 50)]
    move(new["id"], "approved")
    move(new["id"], "published")
    assert [r["status"] for r in mine()] == ["superseded", "published"]
    assert api.refused("POST", "report-card-prints", prints, 409) == "cardIds"

    now = {**prints, "cardIds": [new["id"]]}
    (paper,) = api("POST", "report-card-prints", now, 200)["cards"]
    assert (paper["periodName"], paper["academicYear"], paper["lines"][0]["remark"]) == ("Term 1", "2026-27", WORDS)
    assert paper["learnerName"] and paper["className"]
    transcript = {"output": "xlsx", "cardIds": None, "learnerId": "m20-a"}
    (paper,) = api("POST", "report-card-prints", transcript, 200)["cards"]
    assert (paper["overallRemark"], paper["lines"][0]["remark"], paper["lines"][0]["marksPercent"]) == (None, None, 50)
    assert api.refused("POST", "report-card-prints", {**transcript, "cardIds": [new["id"]]}, 400) == "cardIds"
    api("POST", "report-card-prints", {**transcript, "learnerId": "m20-b"}, 404)

    with cards.connect() as conn:
        events = conn.execute(
            text("SELECT action, changes::text AS changes FROM audit_events WHERE action LIKE 'm22.%'")
        ).all()
    assert {
        "m22.reportCards.made",
        "m22.reportCard.superseded",
        "m22.reportCard.remarksChanged",
        "m22.reportCard.printed",
        "m22.transcript.exported",
    } <= {event.action for event in events}
    assert not any(WORDS in event.changes or "Well done" in event.changes for event in events)

    guardian(client, kc, cards)
    assert len(api("POST", "report-card-prints", now, 200)["cards"]) == 1  # the own child
    assert len(api("POST", "report-card-prints", transcript, 200)["cards"]) == 1
    api("POST", "report-card-prints", prints, 404)  # superseded
    api("POST", "report-cards/make", make, 403)


def test_rights_and_places(client: TestClient, kc: FakeKeycloak, cards: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    api = Api(client)
    for method, path in (
        ("POST", "report-cards/check"),
        ("POST", "report-cards/make"),
        ("POST", "report-cards/status"),
        ("PUT", "report-cards/x/remarks"),
    ):
        api(method, path, {}, 403)
    sign_in(client, kc)
    select = text("SELECT id, scope_kind, scope_target_id FROM role_assignments WHERE user_id = 'usr-ls-priya'")
    with cards.begin() as conn:
        scopes = conn.execute(select).all()
        conn.execute(
            text(
                "INSERT INTO report_cards (id, tenant_id, learner_id, academic_year_id, class_group_id, template_id, "
                "lines, status) VALUES ('m22-far', 'ten-ls', 'm20-a', 'cal-ls-2026', 'm20-cg', 'standard', "
                """'[{"subjectId": "s", "grade": "A", "marksPercent": null}]', 'approved')"""
            )
        )
        conn.execute(
            text(
                "UPDATE role_assignments SET scope_kind = 'campus', scope_target_id = 'elsewhere' "
                "WHERE user_id = 'usr-ls-priya'"
            )
        )
    try:
        api("POST", "report-cards/check", INPUT, 404)
        api("POST", "report-cards/status", {"cardIds": ["m22-far"], "status": "published"}, 404)
        api("POST", "report-cards/m22-far/status", {"status": "published"}, 404)
        api("PUT", "report-cards/m22-far/remarks", {"lines": [], "overallRemark": None}, 404)
        api("POST", "report-card-prints", {"output": "print", "cardIds": ["m22-far"], "learnerId": None}, 404)
    finally:
        with cards.begin() as conn:
            for row in scopes:
                conn.execute(
                    text("UPDATE role_assignments SET scope_kind = :k, scope_target_id = :t WHERE id = :i"),
                    {"k": row.scope_kind, "t": row.scope_target_id, "i": row.id},
                )
