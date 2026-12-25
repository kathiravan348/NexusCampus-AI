"""Exam setup, the final check with extra time, steps, hall tickets and prints (NEX-812)."""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m18.test_setup import Api
from tests.db.m21.test_exams import TEACHER, YEAR, guardian
from tests.db.m21.test_exams import exams as exams
from tests.db.m21.test_exams import m13_vault as m13_vault
from tests.fake_keycloak import FakeKeycloak

EXAM: dict[str, Any] = {
    "institutionId": "ins-ls",
    "academicYearId": YEAR,
    "name": "Half-yearly",
    "startsOn": "2026-09-07",
    "endsOn": "2026-09-11",
}
PAPER: dict[str, Any] = {
    "subjectOfferingId": "m21-off",
    "date": "2026-09-07",
    "start": "09:00",
    "end": "11:00",
    "roomIds": ["m21-r2"],
    "maxMarks": 80,
}
PLAN = (
    "INSERT INTO support_plans (id, tenant_id, learner_id, kind, status, start_on, review_on, "
    "coordinator_staff_profile_id, team_staff_profile_ids, guardian, strengths, needs_summary, created_at, updated_at) "
    "VALUES ('m21-plan', 'ten-ls', 'm21-a', 'iep', 'active', '2026-01-01', '2026-12-01', 'rp-ls-arjun-staff', "
    "ARRAY['rp-ls-arjun-staff'], 'invited', '', '', now(), now())"
)
EXTRA = (
    "INSERT INTO support_accommodations (id, tenant_id, plan_id, category, details, applies_to, extra_time_percent, "
    "active, start_on) VALUES ('m21-acc', 'ten-ls', 'm21-plan', 'extra_time', 'v1:1:YQ==\\:YQ==', 'exams', 25, true, "
    "'2026-01-01')"
)


@pytest.fixture
def office(exams: Engine) -> Iterator[Engine]:
    """The class with a second subject; everything the tests add is removed."""
    with exams.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO subjects (id, tenant_id, institution_id, code, name, kind, active) "
                "VALUES ('m21-sub2', 'ten-ls', 'ins-ls', 'M21T', 'Second', 'core', true)"
            )
        )
        conn.execute(
            text(
                "INSERT INTO subject_offerings (id, tenant_id, academic_year_id, class_group_id, subject_id, "
                "staff_profile_ids) VALUES ('m21-off2', 'ten-ls', :y, 'm21-cg', 'm21-sub2', '{}')"
            ),
            {"y": YEAR},
        )
    try:
        yield exams
    finally:
        with exams.begin() as conn:
            ours = "(SELECT id FROM exams WHERE institution_id = 'ins-ls' AND name IN ('Half-yearly', 'Renamed'))"
            papers = f"(SELECT id FROM exam_papers WHERE exam_id IN {ours})"  # noqa: S608
            for statement in (
                "DELETE FROM revaluation_requests WHERE id = 'm21-asked'",
                f"DELETE FROM hall_tickets WHERE exam_id IN {ours}",  # noqa: S608
                f"DELETE FROM seat_assignments WHERE exam_paper_id IN {papers}",  # noqa: S608
                f"DELETE FROM exam_papers WHERE exam_id IN {ours}",  # noqa: S608
                f"DELETE FROM exams WHERE id IN {ours}",  # noqa: S608
                "DELETE FROM support_accommodations WHERE id = 'm21-acc'",
                "DELETE FROM support_plans WHERE id = 'm21-plan'",
                "DELETE FROM subject_offerings WHERE id = 'm21-off2'",
                "DELETE FROM subjects WHERE id = 'm21-sub2'",
            ):
                conn.execute(text(statement))


def test_exam_and_papers(client: TestClient, kc: FakeKeycloak, office: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    exam = api("POST", "exams", EXAM, 201)
    assert exam["status"] == "planned"
    path = f"exams/{exam['id']}"
    for change, status, wrong in (
        ({"name": "HALF-yearly"}, 409, "name"),
        ({"institutionId": "ins-rv"}, 400, "institutionId"),
        ({"academicYearId": "none"}, 400, "academicYearId"),
        ({"endsOn": "2026-09-01"}, 400, "endsOn"),
        ({"startsOn": "2001-01-01"}, 400, "startsOn"),
        ({"endsOn": "2099-01-01"}, 400, "endsOn"),
    ):
        assert api.refused("POST", "exams", {**EXAM, "name": "Other", **change}, status) == wrong
    paper = api("POST", f"{path}/papers", PAPER, 201)
    papers: tuple[tuple[dict[str, Any], int, str], ...] = (
        ({}, 409, "subjectOfferingId"),
        ({"subjectOfferingId": "none"}, 400, "subjectOfferingId"),
        ({"date": "2026-09-12"}, 400, "date"),
        ({"end": "09:00"}, 400, "end"),
        ({"roomIds": ["none"]}, 400, "roomIds"),
        ({"roomIds": ["m21-r2", "m21-r2"]}, 400, "roomIds"),
        ({"maxMarks": 10.2}, 400, "maxMarks"),
    )
    for change, status, wrong in papers:
        assert api.refused("POST", f"{path}/papers", {**PAPER, **change}, status) == wrong
    assert api.refused("PUT", path, {**EXAM, "startsOn": "2026-09-08"}, 409) == "startsOn"
    assert api("PUT", path, {**EXAM, "name": "Renamed"}, 200)["name"] == "Renamed"
    api("POST", f"exam-papers/{paper['id']}/seat-plan", {}, 200)
    changed = api("PUT", f"exam-papers/{paper['id']}", {**PAPER, "start": "09:30"}, 200)
    assert (changed["id"], changed["start"]) == (paper["id"], "09:30")
    assert client.get(f"/api/v1/exam-papers/{paper['id']}/seats").json()["total"] == 0  # the seats are out of date
    with office.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO revaluation_requests (id, tenant_id, exam_paper_id, learner_id, reason, status, "
                "old_marks, created_at, updated_at) "
                "VALUES ('m21-asked', 'ten-ls', :p, 'm21-a', :r, 'requested', 5, now(), now())"
            ),
            {"p": paper["id"], "r": "v1:1:YQ==:YQ=="},
        )
    assert api.refused("DELETE", f"exam-papers/{paper['id']}", {}, 409) == "revaluation"
    assert api.refused("PUT", f"exam-papers/{paper['id']}", PAPER, 409) == "revaluation"
    with office.begin() as conn:
        conn.execute(text("DELETE FROM revaluation_requests WHERE id = 'm21-asked'"))
    api("DELETE", f"exam-papers/{paper['id']}", {}, 200)
    assert client.get(f"/api/v1/{path}/papers").json()["total"] == 0
    assert api.refused("POST", f"{path}/status", {"status": "scheduled"}, 409) == "papers"
    assert api.refused("PUT", "exam-papers/m21-p2", PAPER, 409) == "status"  # a published exam
    api("PUT", "exams/none", EXAM, 404)
    sign_in(client, kc, **TEACHER)
    api("POST", "exams", {}, 403)
    api("DELETE", "exam-papers/m21-p1", {}, 403)


def test_check_steps_tickets_and_prints(client: TestClient, kc: FakeKeycloak, office: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    path = f"exams/{api('POST', 'exams', EXAM, 201)['id']}"
    one = api("POST", f"{path}/papers", {**PAPER, "roomIds": []}, 201)["id"]
    two_in = {**PAPER, "subjectOfferingId": "m21-off2", "start": "11:15", "end": "12:15"}
    two = api("POST", f"{path}/papers", two_in, 201)["id"]

    def check() -> dict[str, tuple[str | None, list[str]]]:
        rows = client.get(f"/api/v1/{path}/check").json()["papers"]
        return {row["examPaperId"]: (row["lateEnd"], row["problems"]) for row in rows}

    assert check() == {one: (None, ["rooms", "seats"]), two: (None, ["seats"])}
    api("PUT", f"exam-papers/{one}", PAPER, 200)
    for paper in (one, two):
        api("POST", f"exam-papers/{paper}/seat-plan", {}, 200)
    assert check() == {one: (None, []), two: (None, [])}
    with office.begin() as conn:
        conn.execute(text(PLAN))
        conn.execute(text(EXTRA))
    clash = ["roomClash", "learnerClash"]
    assert check() == {one: ("11:30", clash), two: ("12:30", clash)}  # 25 % of two hours reaches into the next paper
    assert api.refused("POST", f"{path}/status", {"status": "scheduled"}, 409) == "papers"
    assert api.refused("POST", f"{path}/status", {"status": "running"}, 409) == "status"
    assert api.refused("POST", f"{path}/hall-tickets", {}, 409) == "status"
    api("PUT", f"exam-papers/{two}", {**two_in, "start": "11:30", "end": "12:30"}, 200)
    api("POST", f"exam-papers/{two}/seat-plan", {}, 200)
    assert check() == {one: ("11:30", []), two: ("12:45", [])}
    assert api("POST", f"{path}/status", {"status": "scheduled"}, 200)["status"] == "scheduled"
    assert api.refused("PUT", f"exam-papers/{one}", PAPER, 409) == "status"
    assert api.refused("PUT", path, EXAM, 409) == "status"

    assert api("POST", f"{path}/hall-tickets", {}, 200) == {"issued": 3}
    assert api("POST", f"{path}/hall-tickets", {}, 200) == {"issued": 0}
    exam_id = path.removeprefix("exams/")
    tickets = [row for row in client.get("/api/v1/hall-tickets").json()["items"] if row["examId"] == exam_id]
    numbers = [row["ticketNumber"] for row in tickets]
    assert len(set(numbers)) == 3 and all(number.startswith("HT-") for number in numbers)
    revoked = next(row for row in tickets if row["learnerId"] == "m21-b")
    assert api("PUT", f"hall-tickets/{revoked['id']}", {"revoked": True}, 200)["revoked"] is True
    assert api("POST", f"{path}/hall-tickets", {}, 200) == {"issued": 0}  # a revoked ticket is not replaced

    base = {"kind": "tickets", "output": "print", "examId": exam_id, "examPaperId": None}
    printed = api("POST", "exam-prints", base, 200)
    assert [row["id"] for row in printed["papers"]] == [one, two]
    assert {row["learnerId"] for row in printed["rows"]} == {"m21-a", "m21-c"}
    assert [seat["examPaperId"] for seat in printed["rows"][0]["seats"]] == [one, two]
    assert printed["rows"][0]["seats"][0]["roomName"] == "Room"
    chart = api("POST", "exam-prints", {**base, "kind": "attendance", "examPaperId": one, "output": "xlsx"}, 200)
    assert [row["learnerId"] for row in chart["rows"]] == ["m21-c", "m21-b", "m21-a"]
    assert [row["seats"][0]["seatLabel"] for row in chart["rows"]] == ["A1", "A2", "A3"]
    assert chart["rows"][1]["ticketNumber"] is None
    assert "11:30" not in str(chart["papers"][0])  # nothing about extra time
    api("POST", "exam-prints", {**base, "examPaperId": one}, 400)
    api("POST", "exam-prints", {**base, "kind": "seating", "examPaperId": "m21-p1"}, 404)  # another exam

    sign_in(client, kc, **TEACHER)
    api("POST", f"{path}/status", {"status": "planned"}, 403)
    api("POST", "exam-prints", base, 404)  # the class is not at the teacher's campus
    guardian(client, kc, office)
    api("POST", "exam-prints", base, 403)
    with office.connect() as conn:
        actions = set(conn.scalars(text("SELECT action FROM audit_events WHERE action LIKE 'm21.%'")))
    assert {
        "m21.exam.moved",
        "m21.examPaper.updated",
        "m21.hallTickets.issued",
        "m21.hallTicket.revoked",
        "m21.examPrint.printed",
        "m21.examPrint.exported",
    } <= actions
