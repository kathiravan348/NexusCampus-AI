"""M88 writes on PostgreSQL as nexus_app: return run lifecycle, validation, legal hold, replay and guards (NEX-484)."""

from collections.abc import Iterator
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import Engine, create_engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m88 import PRIYA, cleanup_archive, seed_archive, set_permission, teacher_role
from tests.db.m88.test_returns import API, TEACHER
from tests.db.m88.test_returns import returns as returns
from tests.fake_keycloak import FakeKeycloak

RUNS = "statutory-return-runs"
START = {"packId": "m88-pack-1", "institutionId": "ins-ls", "periodLabel": " 2027-28 "}
HOLD_ON = {"legalHold": True, "note": "NEX-484 inquiry"}
HOLD_OFF = {"legalHold": False, "note": None}


@pytest.fixture
def m88_db(returns: Engine) -> Iterator[Engine]:
    with returns.begin() as conn:
        seed_archive(conn)
    try:
        yield returns
    finally:
        with returns.begin() as conn:
            conn.execute(text("DELETE FROM statutory_return_runs WHERE id LIKE 'srr-%' AND tenant_id = 'ten-ls'"))
            cleanup_archive(conn)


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
        sql = "SELECT action FROM audit_events WHERE tenant_id = 'ten-ls' AND target_id = :t ORDER BY seq"
        return list(conn.scalars(text(sql), {"t": target}))


def test_run_lifecycle_replay_and_client_id(client: TestClient, kc: FakeKeycloak, m88_db: Engine) -> None:
    sign_in(client, kc)
    client_id, key = str(uuid4()), str(uuid4())
    body = {**START, "clientId": client_id}
    created = post(client, RUNS, body, 201, key=key).json()
    run_id = created["id"]
    assert created["status"] == "draft" and created["periodLabel"] == "2027-28"
    assert created["preparedByStaffProfileId"] == PRIYA and created["outputFileId"] is None
    replayed = post(client, RUNS, body, 201, key=key)
    assert replayed.json() == created and replayed.headers.get("Idempotent-Replay") == "true"
    assert post(client, RUNS, body, 200).json()["id"] == run_id
    post(client, RUNS, {**START, "clientId": str(uuid4())}, 409)

    ready = post(client, f"{RUNS}/{run_id}/validate", None, 200).json()
    assert ready["status"] == "ready" and ready["errorCount"] == 0
    assert ready["outputFileId"].startswith("srf-")
    post(client, f"{RUNS}/{run_id}/validate", None, 409)
    post(client, f"{RUNS}/{run_id}/outcome", {"outcome": "accepted", "rejectionNote": None}, 409)
    post(client, f"{RUNS}/{run_id}/submit", {"authorityReference": "  "}, 422, field="authorityReference")
    submitted = post(client, f"{RUNS}/{run_id}/submit", {"authorityReference": "AUTH-484"}, 200).json()
    assert submitted["status"] == "submitted" and submitted["submittedByStaffProfileId"] == PRIYA
    assert submitted["authorityReference"] == "AUTH-484" and submitted["submittedAt"] is not None
    post(client, f"{RUNS}/{run_id}/submit", {"authorityReference": None}, 409)
    post(client, f"{RUNS}/{run_id}/outcome", {"outcome": "rejected", "rejectionNote": None}, 422, field="rejectionNote")
    post(client, f"{RUNS}/{run_id}/outcome", {"outcome": "accepted", "rejectionNote": "x"}, 422, field="rejectionNote")
    rejected = post(client, f"{RUNS}/{run_id}/outcome", {"outcome": "rejected", "rejectionNote": "Wrong count"}, 200)
    assert rejected.json()["status"] == "rejected" and rejected.json()["rejectionNote"] == "Wrong count"
    post(client, f"{RUNS}/{run_id}/outcome", {"outcome": "accepted", "rejectionNote": None}, 409)
    again = post(client, RUNS, {**START, "clientId": str(uuid4())}, 201).json()
    assert again["id"] != run_id

    assert audits(m88_db, run_id) == [
        "m88.statutoryReturnRun.started",
        "m88.statutoryReturnRun.validated",
        "m88.statutoryReturnRun.submitted",
        "m88.statutoryReturnRun.rejected",
    ]
    with m88_db.begin() as conn:
        changes = conn.scalars(text("SELECT changes::text FROM audit_events WHERE target_id = :t"), {"t": run_id})
        assert all("Wrong count" not in row and "AUTH-484" not in row for row in changes)


def test_validate_open_errors_outcome_and_input_errors(client: TestClient, kc: FakeKeycloak, m88_db: Engine) -> None:
    sign_in(client, kc)
    fixes = post(client, f"{RUNS}/m88-run-draft/validate", None, 200).json()
    assert fixes["status"] == "needs_fixes" and fixes["errorCount"] == 1 and fixes["warningCount"] == 0
    assert fixes["outputFileId"] is None
    post(client, f"{RUNS}/m88-run-draft/submit", {"authorityReference": None}, 409)
    accepted = post(client, f"{RUNS}/m88-run-sub/outcome", {"outcome": "accepted", "rejectionNote": None}, 200)
    assert accepted.json()["status"] == "accepted" and accepted.json()["rejectionNote"] is None

    body = {**START, "clientId": str(uuid4())}
    post(client, RUNS, body, 400, key=None)
    post(client, f"{RUNS}/m88-run-draft/validate", None, 400, key=None)
    post(client, RUNS, {**body, "packId": "m88-pack-missing"}, 422, field="packId")
    post(client, RUNS, {**body, "packId": "m88-pack-2"}, 422, field="institutionId")
    post(client, RUNS, {**body, "institutionId": "ins-rv"}, 422, field="institutionId")
    post(client, RUNS, {**body, "clientId": "not-a-uuid"}, 422, field="clientId")
    post(client, RUNS, {**body, "extra": 1}, 422, field="body")
    post(client, RUNS, {**body, "periodLabel": "x" * 41}, 422, field="periodLabel")
    for path in ("m88-run-rv/validate", "m88-run-missing/submit", "m88-run-rv/outcome"):
        post(client, f"{RUNS}/{path}", {"bad": True}, 404)
    with m88_db.begin() as conn:
        assert conn.scalar(text("SELECT status FROM statutory_return_runs WHERE id = 'm88-run-rv'")) == "ready"


def test_legal_hold_states_replay_and_tenant(client: TestClient, kc: FakeKeycloak, m88_db: Engine) -> None:
    sign_in(client, kc)
    path = "archive-records/m88-arc-rec-1/legal-hold"
    post(client, path, HOLD_ON, 409)
    post(client, path, {"legalHold": False, "note": "x"}, 422, field="note")
    post(client, path, {"legalHold": True, "note": None}, 422, field="note")
    key = str(uuid4())
    lifted = post(client, path, HOLD_OFF, 200, key=key).json()
    assert lifted["legalHold"] is False and lifted["legalHoldNote"] is None
    assert post(client, path, HOLD_OFF, 200, key=key).json() == lifted
    held = post(client, path, HOLD_ON, 200).json()
    assert held["legalHold"] is True and held["legalHoldNote"] == "NEX-484 inquiry"
    assert held["title"] == "Learner Transcript 2025-26" and held["currentVersion"] == 2
    post(client, "archive-records/m88-arc-rec-2/legal-hold", HOLD_ON, 409)
    post(client, "archive-records/m88-arc-rec-rv/legal-hold", HOLD_ON, 404)
    assert audits(m88_db, "m88-arc-rec-1") == ["m88.archiveRecord.legalHoldLifted", "m88.archiveRecord.legalHoldSet"]


def test_permission_split_staff_client_id_and_module_switch(
    client: TestClient, kc: FakeKeycloak, m88_db: Engine, test_db: DbUrls
) -> None:
    sign_in(client, kc)
    client_id = str(uuid4())
    post(client, RUNS, {**START, "clientId": client_id}, 201)
    owner = create_engine(test_db.owner_url)
    with owner.begin() as conn:
        role = teacher_role(conn)
        had = set_permission(conn, role, "m88.archive.manage", True)
    try:
        sign_in(client, kc, **TEACHER)
        post(client, RUNS, {**START, "clientId": str(uuid4())}, 403)
        post(client, f"{RUNS}/m88-run-draft/validate", None, 403)
        post(client, "archive-records/m88-arc-rec-1/legal-hold", HOLD_OFF, 200)
        with owner.begin() as conn:
            set_permission(conn, role, "m88.archive.manage", had)
            had_return = set_permission(conn, role, "m88.return.manage", True)
        try:
            sign_in(client, kc, **TEACHER)
            post(client, "archive-records/m88-arc-rec-1/legal-hold", HOLD_ON, 403)
            post(client, RUNS, {**START, "clientId": client_id}, 409)
        finally:
            with owner.begin() as conn:
                set_permission(conn, role, "m88.return.manage", had_return)
    finally:
        with owner.begin() as conn:
            set_permission(conn, role, "m88.archive.manage", had)

    sign_in(client, kc)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M88'")
    with owner.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        res = post(client, f"{RUNS}/m88-run-draft/validate", None, 403)
        assert res.json()["error"]["code"] == "module_disabled"
    finally:
        with owner.begin() as conn:
            conn.execute(switch, {"on": True})
        owner.dispose()
