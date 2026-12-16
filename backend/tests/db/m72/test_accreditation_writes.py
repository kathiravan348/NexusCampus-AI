"""M72 accreditation writes on PostgreSQL as nexus_app: evidence links, sections, report status (NEX-455)."""

from collections.abc import Iterator
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db import m71
from tests.db.auth_fixtures import sign_in
from tests.db.m72.test_accreditation import API, MANAGER, NO_ACCESS, READER
from tests.db.m72.test_accreditation import accreditation as accreditation
from tests.fake_keycloak import FakeKeycloak

LINKS = "accreditation-evidence-links"
EVIDENCE: dict[str, Any] = {
    "institutionId": "ins-nb",
    "criterionId": "m72-cr-1",
    "sourceModule": "M71",
    "sourceRef": {"entity": "research_project", "id": "m71-prj-active"},
    "summary": " Funded research project ",
}


@pytest.fixture
def writes_db(accreditation: Engine) -> Iterator[Engine]:
    with accreditation.begin() as conn:
        m71.seed(conn)
    try:
        yield accreditation
    finally:
        with accreditation.begin() as conn:
            conn.execute(
                text("DELETE FROM accreditation_evidence_links WHERE tenant_id = 'ten-nb' AND id LIKE 'ael-%'")
            )
            m71.cleanup(conn)


def post(
    client: TestClient, path: str, data: object, status: int, *, key: str | None = "", field: str = ""
) -> Response:
    headers = {CSRF_HEADER: client.cookies[CSRF_COOKIE]}
    if key is not None:
        headers["Idempotency-Key"] = key or str(uuid4())
    response = client.post(API + path, json=data, headers=headers)
    assert response.status_code == status, response.text
    if field:
        assert [detail["path"] for detail in response.json()["error"]["details"]] == [field]
    return response


def audits(engine: Engine, target: str) -> list[str]:
    with engine.begin() as conn:
        sql = "SELECT action FROM audit_events WHERE tenant_id = 'ten-nb' AND target_id = :t ORDER BY seq"
        return list(conn.scalars(text(sql), {"t": target}))


def test_link_and_review_evidence(client: TestClient, kc: FakeKeycloak, writes_db: Engine) -> None:
    body = {**EVIDENCE, "clientId": str(uuid4())}
    sign_in(client, kc, **READER)
    post(client, LINKS, body, 403)
    sign_in(client, kc, **MANAGER)
    post(client, LINKS, body, 400, key=None)
    post(client, LINKS, {**body, "sourceModule": "X1"}, 422, field="sourceModule")
    post(client, LINKS, {**body, "summary": " "}, 422, field="summary")
    post(client, LINKS, {**body, "institutionId": "ins-ls"}, 404)
    post(client, LINKS, {**body, "criterionId": "m72-cr-ls"}, 404)
    post(client, LINKS, {**body, "sourceRef": {"entity": "research_project", "id": "m71-prj-ls"}}, 404)
    post(client, LINKS, {**body, "sourceRef": {"entity": "grant", "id": "m71-prj-active"}}, 404)
    post(client, LINKS, {**body, "clientId": str(uuid4()), "criterionId": "m72-cr-k12"}, 409)  # not for he
    post(client, LINKS, {**body, "clientId": str(uuid4()), "criterionId": "m72-cr-d"}, 409)  # draft framework
    key = str(uuid4())
    link = post(client, LINKS, body, 201, key=key).json()
    assert (
        link["status"] == "proposed" and link["aiSuggested"] is False and link["summary"] == "Funded research project"
    )
    assert post(client, LINKS, body, 201, key=key).json() == link  # replay
    assert post(client, LINKS, body, 200).json()["id"] == link["id"]  # same clientId

    path = f"{LINKS}/{link['id']}/review"
    post(client, path, {"decision": "proposed"}, 422, field="decision")
    reviewed = post(client, path, {"decision": "accepted"}, 200).json()
    assert reviewed["reviewedByStaffProfileId"] == "rp-nb-robert-staff" and reviewed["reviewedAt"]
    post(client, path, {"decision": "rejected"}, 409)
    post(client, f"{LINKS}/m72-ael-ls/review", {"decision": "accepted"}, 404)
    assert post(client, f"{LINKS}/m72-ael-prop/review", {"decision": "rejected"}, 200).json()["status"] == "rejected"
    assert audits(writes_db, link["id"]) == [
        "m72.accreditationEvidenceLink.linked",
        "m72.accreditationEvidenceLink.reviewed",
    ]
    with writes_db.begin() as conn:
        changes = conn.scalar(
            text("SELECT changes::text FROM audit_events WHERE target_id = :t LIMIT 1"), {"t": link["id"]}
        )
    assert "Funded" not in str(changes)


def test_sections_review_and_status(client: TestClient, kc: FakeKeycloak, writes_db: Engine) -> None:
    sign_in(client, kc, **NO_ACCESS)
    post(
        client, "accreditation-self-study-reports/m72-rep-draft/sections", {"criterionId": "m72-cr-1", "body": "x"}, 403
    )
    sign_in(client, kc, **MANAGER)
    base = "accreditation-self-study-reports/m72-rep-draft"
    post(client, base + "/sections", {"criterionId": "m72-cr-nb", "body": "x"}, 422, field="criterionId")
    post(client, base + "/sections", {"criterionId": "m72-cr-1", "body": ""}, 422, field="body")
    post(client, base + "/status", {"status": "submitted"}, 422, field="status")
    post(client, base + "/status", {"status": "approved"}, 409)
    added = post(client, base + "/sections", {"criterionId": "m72-cr-1a", "body": " New text "}, 200).json()
    assert [s["criterionId"] for s in added["sections"]] == ["m72-cr-2", "m72-cr-1", "m72-cr-1a"]
    assert added["sections"][2] == {
        "criterionId": "m72-cr-1a",
        "body": "New text",
        "aiDrafted": False,
        "reviewedByStaffProfileId": None,
        "reviewedAt": None,
    }
    post(client, base + "/sections/review", {"criterionId": "m72-cr-nb"}, 422, field="criterionId")
    assert post(client, base + "/status", {"status": "in_review"}, 200).json()["status"] == "in_review"
    post(client, base + "/sections", {"criterionId": "m72-cr-1", "body": "Late"}, 409)
    post(client, base + "/status", {"status": "approved"}, 409)  # the AI section is unreviewed
    reviewed = post(client, base + "/sections/review", {"criterionId": "m72-cr-1"}, 200).json()
    section = reviewed["sections"][1]
    assert section["aiDrafted"] is True and section["reviewedByStaffProfileId"] == "rp-nb-robert-staff"
    approved = post(client, base + "/status", {"status": "approved"}, 200).json()
    assert approved["approvedByStaffProfileId"] == "rp-nb-robert-staff" and approved["approvedAt"]
    post(client, base + "/sections/review", {"criterionId": "m72-cr-2"}, 409)
    post(client, base + "/status", {"status": "drafting"}, 409)
    post(client, "accreditation-self-study-reports/m72-rep-ls/status", {"status": "in_review"}, 404)
    assert audits(writes_db, "m72-rep-draft")[-4:] == [
        "m72.accreditationSelfStudyReport.sectionSaved",
        "m72.accreditationSelfStudyReport.status",
        "m72.accreditationSelfStudyReport.sectionReviewed",
        "m72.accreditationSelfStudyReport.approved",
    ]
    with writes_db.begin() as conn:
        sql = "SELECT changes::text FROM audit_events WHERE target_id = 'm72-rep-draft'"
        changes = conn.scalars(text(sql)).all()
    assert not any("New text" in str(row) for row in changes)
