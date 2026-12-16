"""M71 research writes on PostgreSQL as nexus_app: projects, grants, ethics submission and decision (NEX-489)."""

from collections.abc import Iterator
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import Engine, create_engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m71 import cleanup_writes
from tests.db.m71.test_research import API, MANAGER, NO_ACCESS, READER
from tests.db.m71.test_research_outputs import outputs as outputs
from tests.fake_keycloak import FakeKeycloak

DECIDER: dict[str, Any] = {
    "organization": ["ten-nb"],
    "email": "marcus.lee@northbridge.example.edu",
    "sub": "kc-marcus",
}
ROBERT = "rp-nb-robert-staff"
PROJECT: dict[str, Any] = {
    "code": "R-NEW/1",
    "title": " Soil carbon ",
    "summary": None,
    "startOn": "2027-01-01",
    "endOn": None,
    "team": [{"staffProfileId": ROBERT, "role": "principal_investigator"}],
    "learnerIds": [],
}
GRANT: dict[str, Any] = {"projectId": "m71-prj-active", "sponsorName": "Earth Fund", "currency": "USD"}
AWARD: dict[str, Any] = {
    "outcome": "awarded",
    "awardedAmount": 300000,
    "awardedOn": "2026-12-20",
    "startsOn": "2027-01-01",
    "endsOn": "2028-01-01",
}
_GRANT_SQL = (
    "INSERT INTO role_permissions (tenant_id, role_id, permission_code) VALUES ('ten-nb', 'role-nb-teacher', :c)"
)


@pytest.fixture
def writes_db(outputs: Engine) -> Iterator[Engine]:
    with outputs.begin() as conn:
        conn.execute(text(_GRANT_SQL), {"c": "m71.ethics.decide"})
    try:
        yield outputs
    finally:
        with outputs.begin() as conn:
            cleanup_writes(conn)
            conn.execute(
                text(
                    "DELETE FROM role_permissions WHERE tenant_id = 'ten-nb' AND role_id = 'role-nb-teacher' "
                    "AND permission_code = 'm71.ethics.decide'"
                )
            )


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


def test_project_propose_dedupe_and_status(client: TestClient, kc: FakeKeycloak, writes_db: Engine) -> None:
    sign_in(client, kc, **READER)
    post(client, "research-projects", {**PROJECT, "clientId": str(uuid4())}, 403)
    sign_in(client, kc, **MANAGER)
    post(client, "research-projects", {**PROJECT, "clientId": str(uuid4())}, 400, key=None)
    body = {**PROJECT, "clientId": str(uuid4())}
    for bad, field in (
        ({"code": "bad"}, "code"),
        ({"endOn": "2026-12-31"}, "endOn"),
        ({"team": [{"staffProfileId": ROBERT, "role": "researcher"}]}, "team"),
        ({"team": [{"staffProfileId": "rp-nb-marcus-guardian", "role": "principal_investigator"}]}, "team"),
        ({"team": [{"staffProfileId": "rp-ls-priya-staff", "role": "principal_investigator"}]}, "team"),
        ({"learnerIds": ["lrn-missing"]}, "learnerIds"),
        ({"extra": 1}, "body"),
    ):
        post(client, "research-projects", {**body, **bad}, 422, field=field)
    key = str(uuid4())
    created = post(client, "research-projects", body, 201, key=key).json()
    assert (
        created["status"] == "proposed" and created["title"] == "Soil carbon" and created["institutionId"] == "ins-nb"
    )
    assert post(client, "research-projects", body, 201, key=key).json() == created  # replay
    assert post(client, "research-projects", body, 200).json()["id"] == created["id"]  # same clientId
    post(client, "research-projects", {**PROJECT, "clientId": str(uuid4())}, 409)  # duplicate code
    assert audits(writes_db, created["id"]) == ["m71.researchProject.proposed"]

    path = f"research-projects/{created['id']}/status"
    post(client, path, {"status": "completed", "endOn": None}, 422, field="endOn")
    post(client, path, {"status": "completed", "endOn": "2027-02-01"}, 409)
    assert post(client, path, {"status": "active", "endOn": None}, 200).json()["status"] == "active"
    post(client, path, {"status": "completed", "endOn": "2026-12-01"}, 422, field="endOn")
    done = post(client, path, {"status": "completed", "endOn": "2027-02-01"}, 200).json()
    assert done["endOn"] == "2027-02-01"
    post(client, path, {"status": "withdrawn", "endOn": None}, 409)
    post(client, "research-projects/m71-prj-ls/status", {"status": "active", "endOn": None}, 404)

    sign_in(client, kc, **DECIDER)  # teacher + ethics decide, no manage
    post(client, "research-projects", body, 403)
    with writes_db.begin() as conn:
        conn.execute(text(_GRANT_SQL), {"c": "m71.research.manage"})
    try:
        post(client, "research-projects", body, 409)  # another user's clientId
    finally:
        with writes_db.begin() as conn:
            conn.execute(
                text(
                    "DELETE FROM role_permissions WHERE tenant_id = 'ten-nb' AND role_id = 'role-nb-teacher' "
                    "AND permission_code = 'm71.research.manage'"
                )
            )


def test_grant_lifecycle(client: TestClient, kc: FakeKeycloak, writes_db: Engine) -> None:
    sign_in(client, kc, **MANAGER)
    body = {**GRANT, "clientId": str(uuid4()), "requestedAmount": 500000}
    post(client, "research-grants", {**body, "currency": "XYZ"}, 422, field="currency")
    post(client, "research-grants", {**body, "requestedAmount": 0}, 422, field="requestedAmount")
    post(client, "research-grants", {**body, "projectId": "m71-prj-ls"}, 404)
    post(client, "research-grants", {**body, "projectId": "m71-prj-wd", "clientId": str(uuid4())}, 409)
    grant = post(client, "research-grants", body, 201).json()
    assert grant["status"] == "drafting" and grant["submittedAt"] is None
    assert post(client, "research-grants", body, 200).json()["id"] == grant["id"]

    path = f"research-grants/{grant['id']}"
    post(client, path + "/outcome", AWARD, 409)
    post(client, path + "/submit", {}, 422, field="sponsorReference")
    submitted = post(client, path + "/submit", {"sponsorReference": " SF-9 "}, 200).json()
    assert submitted["status"] == "submitted" and submitted["sponsorReference"] == "SF-9" and submitted["submittedAt"]
    post(client, path + "/submit", {"sponsorReference": None}, 409)
    post(client, path + "/outcome", {**AWARD, "awardedAmount": None}, 422, field="awardedAmount")
    post(client, path + "/outcome", {**AWARD, "endsOn": "2026-12-31"}, 422, field="endsOn")
    post(client, path + "/outcome", {**AWARD, "awardedAmount": 500001}, 422, field="awardedAmount")
    awarded = post(client, path + "/outcome", AWARD, 200).json()
    assert awarded["status"] == "awarded" and awarded["awardedAmount"] == 300000
    post(client, path + "/outcome", {"outcome": "declined", **dict.fromkeys(list(AWARD)[1:])}, 409)
    post(client, "research-grants/m71-gr-ls/submit", {"sponsorReference": None}, 404)
    assert audits(writes_db, grant["id"]) == [
        "m71.researchGrant.drafted",
        "m71.researchGrant.submitted",
        "m71.researchGrant.outcome",
    ]


def test_ethics_submit_and_decision(client: TestClient, kc: FakeKeycloak, writes_db: Engine, test_db: DbUrls) -> None:
    decision = {"decision": "approved", "conditions": None, "validFrom": "2027-01-01", "validUntil": "2028-01-01"}
    sign_in(client, kc, **DECIDER)
    post(client, "research-ethics-approvals/m71-eth-draft/submit", None, 403)  # decide only, no manage
    post(client, "research-ethics-approvals/m71-eth-draft/decision", decision, 409)  # still draft
    sign_in(client, kc, **MANAGER)
    post(client, "research-ethics-approvals/m71-eth-draft/decision", decision, 403)  # Robert is on the team
    submitted = post(client, "research-ethics-approvals/m71-eth-draft/submit", None, 200).json()
    assert submitted["status"] == "submitted" and submitted["submittedAt"]
    post(client, "research-ethics-approvals/m71-eth-draft/submit", None, 409)
    post(client, "research-ethics-approvals/m71-eth-ls/submit", None, 404)

    sign_in(client, kc, **READER)  # Elena: teacher with decide, but on the project team
    post(client, "research-ethics-approvals/m71-eth-draft/decision", decision, 403)
    sign_in(client, kc, **DECIDER)
    path = "research-ethics-approvals/m71-eth-draft/decision"
    post(client, path, {**decision, "conditions": "x"}, 422, field="conditions")
    post(client, path, {**decision, "validUntil": "2026-01-01"}, 422, field="validUntil")
    post(client, path, {**decision, "decision": "rejected"}, 422)
    key = str(uuid4())
    decided = post(
        client, path, {**decision, "decision": "approved_with_conditions", "conditions": " Report "}, 200, key=key
    ).json()
    assert decided["decidedByStaffProfileId"] == "rp-nb-marcus-staff" and decided["conditions"] == "Report"
    assert (
        post(
            client, path, {**decision, "decision": "approved_with_conditions", "conditions": " Report "}, 200, key=key
        ).json()
        == decided
    )  # replay
    post(client, path, decision, 409)
    assert audits(writes_db, "m71-eth-draft") == [
        "m71.researchEthicsApproval.submitted",
        "m71.researchEthicsApproval.decided",
    ]
    with writes_db.begin() as conn:
        changes = conn.scalar(
            text("SELECT changes::text FROM audit_events WHERE target_id = 'm71-eth-draft' ORDER BY seq DESC LIMIT 1")
        )
    assert "Report" not in str(changes)

    sign_in(client, kc, **NO_ACCESS)
    post(client, path, decision, 403)
    owner = create_engine(test_db.owner_url)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-nb' AND module_id = 'M71'")
    sign_in(client, kc, **MANAGER)
    with owner.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        res = post(client, "research-ethics-approvals/m71-eth-cond/submit", None, 403)
        assert res.json()["error"]["code"] == "module_disabled"
    finally:
        with owner.begin() as conn:
            conn.execute(switch, {"on": True})
        owner.dispose()
