"""Marks, exam and report lists show a staff member only the places of their own right (NEX-820)."""

from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from tests.db.conftest import DbUrls
from tests.db.first_year.school import START, Body, School, provision, set_up
from tests.db.first_year.test_year import admit, results
from tests.fake_keycloak import FakeKeycloak

READS = ["m20.marks.read", "m21.exams.read", "m22.reports.read", "m23.documents.read", "m23.documents.issue"]
LISTS = ("assessments", "report-cards", "issued-documents", "hall-tickets", "revaluation-requests")


def reader(s: School, name: str, kind: str, target: str, role: str) -> None:
    place = {"institutionId": s.id, "campusId": None, "effectiveFrom": str(START)}
    body: Body = {"personId": None, "legalName": name, "email": s.mail(name), "roleId": role}
    s.post("users/invite", {**body, "scope": {"kind": kind, "targetId": target}, "staffProfile": place})


def test_only_the_own_places(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    provision(client, test_db, "k12")
    s = School(client, kc, "k12")
    s.enter("head")
    ids = set_up(s)
    admit(s, ids)
    results(s, ids)
    certificate = {"learnerId": ids["a"], "kind": "bonafide", "academicYearId": ids["year"], "purpose": "Bank"}
    document = s.post("issued-documents", {**certificate, "conduct": None, "reason": None})["id"]
    address = {"line1": "2 North Road", "city": "Chennai", "countryCode": "IN"}
    north = s.post(
        "campuses", {"institutionId": s.id, "code": "NORTH", "name": "North", "timeZone": None, "address": address}
    )["id"]
    role = s.post("roles", {"name": "Reader", "permissions": READS, "allowedScopeKinds": ["campus", "class"]})["id"]
    reader(s, "main", "campus", ids["campus"], role)
    reader(s, "north", "campus", north, role)
    reader(s, "class", "class", ids["class"], role)
    reader(s, "other", "class", ids["target"], role)
    assessment = s.items("assessments")[0]["id"]

    def seen(who: str) -> dict[str, list[dict[str, Any]]]:
        s.enter(who)
        return {path: s.items(path) for path in LISTS}

    for who in ("main", "class"):
        now = seen(who)
        assert len(now["assessments"]) == 1 and len(now["report-cards"]) == 3, who
        assert [row["id"] for row in now["issued-documents"]] == [document], who
        assert len(s.items(f"assessments/{assessment}/marks")) == 2, who
    for who in ("north", "other"):
        assert not any(seen(who).values()), who
        for path in (f"assessments/{assessment}/marks", f"assessments/{assessment}/roster"):
            assert client.get(f"/api/v1/{path}").status_code == 404, path
        for path in ("report-cards", "issued-documents", "hall-tickets"):
            assert client.get(f"/api/v1/{path}", params={"learnerId": ids["a"]}).status_code == 404, path
        assert client.get("/api/v1/report-cards", params={"classGroupId": ids["class"]}).status_code == 404
        s.post(f"issued-documents/{document}/revoke", {"reason": "No"}, 404)

    # A learner who left the class is out of the reach of that class's reader, but not of the campus.
    engine = create_engine(test_db.owner_url)
    ended = "UPDATE enrolments SET effective_from = :d, effective_to = :d, status = 'completed' WHERE learner_id = :l"
    with engine.begin() as conn:
        done = conn.execute(text(ended), {"d": datetime.now(UTC).date() - timedelta(days=1), "l": ids["a"]})
        assert done.rowcount == 1
    engine.dispose()
    assert seen("class")["issued-documents"] == []
    assert [row["id"] for row in seen("main")["issued-documents"]] == [document]
