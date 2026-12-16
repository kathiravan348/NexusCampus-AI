"""M90 policy writes on PostgreSQL: version approval with supersede, acknowledgement subjects and replay (NEX-485)."""

from datetime import date
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.modules.m90.writes import add_months
from tests.db.auth_fixtures import sign_in
from tests.db.m90 import HELEN
from tests.db.m90.test_governance import MANAGER, NO_ACCESS, READER
from tests.db.m90.test_governance import governance as governance
from tests.db.m90.test_governance_writes import audits, post
from tests.db.m90.test_policies import LEARNER
from tests.db.m90.test_policies import policies as policies
from tests.fake_keycloak import FakeKeycloak

ACKS = "policy-acknowledgements"
AMIRA: dict[str, Any] = {"organization": ["ten-rv"], "email": "amira.shah@riverside.example.edu", "sub": "kc-amira"}
APPROVE = {"effectiveFrom": "2027-01-31", "nextReviewOn": None, "approvingBodyId": "m90-body-board"}


def test_add_months_clamps_to_month_end() -> None:
    assert add_months(date(2027, 1, 31), 1) == date(2027, 2, 28)
    assert add_months(date(2027, 11, 30), 3) == date(2028, 2, 29)
    assert add_months(date(2026, 6, 15), 12) == date(2027, 6, 15)


def test_approve_supersedes_and_guards(client: TestClient, kc: FakeKeycloak, policies: Engine) -> None:
    sign_in(client, kc, **READER)
    post(client, "policy-versions/m90-pv-1b/approve", APPROVE, 403)
    sign_in(client, kc, **MANAGER)
    path = "policy-versions/m90-pv-1b/approve"
    post(client, path, {**APPROVE, "nextReviewOn": "2027-01-31"}, 422, field="nextReviewOn")
    post(client, path, {**APPROVE, "effectiveFrom": "31-01-2027"}, 422, field="effectiveFrom")
    post(client, path, {**APPROVE, "approvingBodyId": "m90-body-ls"}, 404)
    post(client, "policy-versions/m90-pv-ls/approve", APPROVE, 404)
    approved = post(client, path, APPROVE, 200).json()
    assert approved["status"] == "approved" and approved["approvedByStaffProfileId"] == HELEN
    assert approved["nextReviewOn"] == "2028-01-31" and approved["approvingBodyId"] == "m90-body-board"
    post(client, path, APPROVE, 409)
    with policies.begin() as conn:
        old = conn.scalar(text("SELECT status FROM policy_versions WHERE id = 'm90-pv-1a'"))
    assert old == "superseded"
    assert audits(policies, "m90-pv-1a") == ["m90.policyVersion.superseded"]
    assert audits(policies, "m90-pv-1b") == ["m90.policyVersion.approved"]

    profile = text("UPDATE role_profiles SET status = :s WHERE id = :p")
    with policies.begin() as conn:
        conn.execute(profile, {"s": "inactive", "p": HELEN})
    try:
        post(client, "policy-versions/m90-pv-3a/approve", APPROVE, 403)
    finally:
        with policies.begin() as conn:
            conn.execute(profile, {"s": "active", "p": HELEN})


def test_acknowledge_subjects_retry_and_replay(client: TestClient, kc: FakeKeycloak, policies: Engine) -> None:
    sign_in(client, kc, **AMIRA)
    client_id, key = str(uuid4()), str(uuid4())
    body = {"clientId": client_id, "policyVersionId": "m90-pv-1a"}
    created = post(client, ACKS, body, 201, key=key).json()
    assert created["subject"] == {"kind": "staff", "id": "rp-rv-amira-staff"}
    replayed = post(client, ACKS, body, 201, key=key)
    assert replayed.json() == created and replayed.headers.get("Idempotent-Replay") == "true"
    assert post(client, ACKS, body, 200).json()["id"] == created["id"]
    post(client, ACKS, {**body, "clientId": str(uuid4())}, 409)
    guardian = post(client, ACKS, {"clientId": str(uuid4()), "policyVersionId": "m90-pv-4a"}, 201).json()
    assert guardian["subject"] == {"kind": "guardian", "id": "rp-rv-amira-guardian"}
    for version, status in (("m90-pv-1b", 409), ("m90-pv-2a", 409), ("m90-pv-5a", 409), ("m90-pv-ls", 404)):
        post(client, ACKS, {"clientId": str(uuid4()), "policyVersionId": version}, status)
    post(client, ACKS, {"clientId": "x", "policyVersionId": "m90-pv-1a"}, 422, field="clientId")
    post(client, ACKS, body, 400, key=None)
    with policies.begin() as conn:
        rows = conn.scalars(text("SELECT changes::text FROM audit_events WHERE target_id = :t"), {"t": created["id"]})
        assert all("rp-rv-amira" not in row for row in rows)

    sign_in(client, kc, **READER)  # Tom: his own acknowledgement exists with another clientId
    post(client, ACKS, body, 409, key=key)
    sign_in(client, kc, **LEARNER)
    learner = post(client, ACKS, {"clientId": str(uuid4()), "policyVersionId": "m90-pv-3a"}, 201).json()
    assert learner["subject"] == {"kind": "learner", "id": "m90-lrn-oliver"}
    post(client, ACKS, {"clientId": str(uuid4()), "policyVersionId": "m90-pv-4a"}, 403)
    sign_in(client, kc, **NO_ACCESS)  # guardian without m90.policy.acknowledge
    post(client, ACKS, {"clientId": str(uuid4()), "policyVersionId": "m90-pv-4a"}, 403)

    sign_in(client, kc, **AMIRA)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-rv' AND module_id = 'M90'")
    with policies.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        res = post(client, ACKS, {"clientId": str(uuid4()), "policyVersionId": "m90-pv-3a"}, 403)
        assert res.json()["error"]["code"] == "module_disabled"
    finally:
        with policies.begin() as conn:
            conn.execute(switch, {"on": True})
